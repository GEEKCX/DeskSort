//! 桌面执行层：找到资源管理器的桌面图标列表（SysListView32），跨进程读写图标名称与坐标。
//!
//! 关键事实（Win11 26300 实测）：
//! - 桌面图标列表在 SHELLDLL_DefView → SysListView32 里，属于 explorer.exe 进程；
//! - 跨进程读文本 / 坐标：VirtualAllocEx + SendMessageTimeoutW(LVM_GETITEMW / LVM_GETITEMPOSITION)；
//! - 写入位置用 LVM_SETITEMPOSITION，wParam=索引，lParam=MAKELPARAM(x,y)（列表视图客户区坐标）；
//! - 开启“自动排列”时列表带 LVS_AUTOARRANGE 样式，必须先清掉才能自由摆放；
//! - 开启“对齐网格”时坐标会被吸附到 网格原点 + k*(间距)，网格原点需从现有图标位置反推。

use crate::icons;
use crate::win32::*;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::ffi::c_void;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

const LVM_GETEXTENDEDSTYLE: u32 = 0x1037;
const LVS_EX_SNAPTOGRID: u32 = 0x00080000;
const MEM_SIZE: usize = 4096;
const TEXT_CAP: usize = 512;

// ── 对外数据结构 ─────────────────────────────────────────────────────

#[derive(Serialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub struct WorkOut {
    pub w: i32,
    pub h: i32,
}

/// 图标网格：相对于主屏工作区左上角的原点、步长和容量。
#[derive(Serialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub struct GridOut {
    pub cw: i32,
    pub ch: i32,
    pub ox: i32,
    pub oy: i32,
    pub cols: i32,
    pub rows: i32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemOut {
    pub index: i32,
    pub name: String,
    pub kind: String,
    pub ext: String,
    pub mtime: i64,
    pub path: Option<String>,
    pub icon: Option<String>,
    /// 相对于主屏工作区左上角的位置
    pub x: i32,
    pub y: i32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapItem {
    pub index: i32,
    pub name: String,
    pub x: i32,
    pub y: i32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanOut {
    pub work: WorkOut,
    pub grid: GridOut,
    pub auto_arrange: bool,
    pub snap_to_grid: bool,
    pub items: Vec<ItemOut>,
    /// 不在主屏工作区内、不参与整理的图标数（其他显示器等）
    pub skipped: usize,
    pub total: usize,
    pub can_undo: bool,
    pub undo_snapshot: Option<Vec<SnapItem>>,
}

#[derive(Deserialize, Clone)]
pub struct MoveIn {
    pub index: i32,
    pub name: String,
    /// 相对于主屏工作区左上角的目标位置
    pub x: i32,
    pub y: i32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyOut {
    pub applied: usize,
    pub mismatched: usize,
    pub moved: Vec<SnapItem>,
    pub snapshot: Vec<SnapItem>,
    pub auto_arrange_cleared: bool,
}

#[derive(Serialize)]
pub struct UndoOut {
    pub restored: usize,
}

/// 整理前快照（落盘，重开应用仍可撤销）。坐标相对于主屏工作区。
#[derive(Serialize, Deserialize, Clone)]
pub struct SavedItem {
    pub index: i32,
    pub name: String,
    pub x: i32,
    pub y: i32,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct SavedSnapshot {
    pub originally_auto: bool,
    pub items: Vec<SavedItem>,
}

// ── 桌面列表视图封装 ─────────────────────────────────────────────────

struct Desktop {
    hwnd: HWND,
    process: HANDLE,
    mem: *mut c_void,
    origin: POINT,
    work: RECT,
}

impl Desktop {
    unsafe fn open() -> Result<Desktop, String> {
        let hwnd = find_desktop_listview().ok_or("没有找到桌面图标列表，请确认资源管理器正在运行")?;
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == 0 {
            return Err("无法获取桌面进程".into());
        }
        let process = OpenProcess(
            PROCESS_VM_OPERATION | PROCESS_VM_READ | PROCESS_VM_WRITE | PROCESS_QUERY_INFORMATION,
            0,
            pid,
        );
        if process.is_null() {
            return Err(format!("无法打开桌面进程：{}", std::io::Error::last_os_error()));
        }
        let mem = VirtualAllocEx(
            process,
            std::ptr::null_mut(),
            MEM_SIZE,
            MEM_COMMIT | MEM_RESERVE,
            PAGE_READWRITE,
        );
        if mem.is_null() {
            CloseHandle(process);
            return Err("无法在桌面进程中分配临时内存".into());
        }
        let (work, origin) = work_area_and_origin(hwnd);
        Ok(Desktop { hwnd, process, mem, origin, work })
    }

    unsafe fn send(&self, msg: u32, w: usize, l: isize) -> isize {
        let mut res: usize = 0;
        SendMessageTimeoutW(self.hwnd, msg, w, l, SMTO_ABORTIFHUNG, 2000, &mut res);
        res as isize
    }

    unsafe fn count(&self) -> i32 {
        self.send(LVM_GETITEMCOUNT, 0, 0) as i32
    }

    unsafe fn name(&self, i: i32) -> String {
        let hdr = std::mem::size_of::<LVITEMW>();
        let mut item: LVITEMW = zeroed();
        item.mask = LVIF_TEXT;
        item.i_item = i;
        item.i_sub_item = 0;
        item.psz_text = (self.mem as usize + hdr) as *mut u16;
        item.cch_text_max = TEXT_CAP as i32;
        let mut written = 0usize;
        WriteProcessMemory(
            self.process,
            self.mem,
            &item as *const _ as *const c_void,
            hdr,
            &mut written,
        );
        self.send(LVM_GETITEMW, 0, self.mem as isize);
        let mut buf = vec![0u16; TEXT_CAP];
        ReadProcessMemory(
            self.process,
            (self.mem as usize + hdr) as *const c_void,
            buf.as_mut_ptr() as *mut c_void,
            TEXT_CAP * 2,
            &mut written,
        );
        let len = buf.iter().position(|&c| c == 0).unwrap_or(0);
        String::from_utf16_lossy(&buf[..len])
    }

    unsafe fn pos(&self, i: i32) -> POINT {
        let mut p = POINT::default();
        let mut got = 0usize;
        self.send(LVM_GETITEMPOSITION, i as usize, self.mem as isize);
        ReadProcessMemory(
            self.process,
            self.mem as *const c_void,
            &mut p as *mut POINT as *mut c_void,
            8,
            &mut got,
        );
        p
    }

    unsafe fn set_pos(&self, i: i32, x: i32, y: i32) -> bool {
        let lp = (((y as u32) & 0xffff) << 16) | ((x as u32) & 0xffff);
        self.send(LVM_SETITEMPOSITION, i as usize, lp as isize) != 0
    }

    unsafe fn spacing(&self) -> (i32, i32) {
        let r = self.send(LVM_GETITEMSPACING, 0, 0) as u32;
        ((r & 0xffff) as i32, ((r >> 16) & 0xffff) as i32)
    }

    unsafe fn style(&self) -> isize {
        GetWindowLongPtrW(self.hwnd, GWL_STYLE)
    }

    unsafe fn ext_style(&self) -> u32 {
        self.send(LVM_GETEXTENDEDSTYLE, 0, 0) as u32
    }
}

impl Drop for Desktop {
    fn drop(&mut self) {
        unsafe {
            if !self.mem.is_null() {
                VirtualFreeEx(self.process, self.mem, 0, MEM_RELEASE);
            }
            if !self.process.is_null() {
                CloseHandle(self.process);
            }
        }
    }
}

unsafe fn find_desktop_listview() -> Option<HWND> {
    let def = wide("SHELLDLL_DefView");
    let sys = wide("SysListView32");
    let progman = FindWindowW(wide("Progman").as_ptr(), std::ptr::null());
    let mut defview = FindWindowExW(progman, std::ptr::null_mut(), def.as_ptr(), std::ptr::null());
    if defview.is_null() {
        // 壁纸轮播等情况下 SHELLDLL_DefView 会挂到某个 WorkerW 下
        let mut tops: Vec<HWND> = Vec::new();
        unsafe extern "system" fn collect(h: HWND, l: LPARAM) -> BOOL {
            let v = &mut *(l as *mut Vec<HWND>);
            v.push(h);
            1
        }
        EnumWindows(Some(collect), &mut tops as *mut _ as LPARAM);
        for h in tops {
            let dv = FindWindowExW(h, std::ptr::null_mut(), def.as_ptr(), std::ptr::null());
            if !dv.is_null() {
                defview = dv;
                break;
            }
        }
    }
    if defview.is_null() {
        return None;
    }
    let lv = FindWindowExW(defview, std::ptr::null_mut(), sys.as_ptr(), std::ptr::null());
    if lv.is_null() {
        None
    } else {
        Some(lv)
    }
}

// ── 分类 ─────────────────────────────────────────────────────────────

fn kind_by_ext(ext: &str) -> &'static str {
    match ext {
        "doc" | "docx" | "docm" | "dot" | "dotx" | "dotm" | "xls" | "xlsx" | "xlsm" | "xlsb" | "xlt"
        | "xltx" | "ppt" | "pptx" | "pptm" | "pot" | "potx" | "pps" | "ppsx" | "pdf" | "rtf" | "odt"
        | "ods" | "odp" | "wps" | "et" | "dps" | "epub" => "doc",
        "jpg" | "jpeg" | "png" | "gif" | "bmp" | "webp" | "tif" | "tiff" | "heic" | "heif" | "svg"
        | "ico" | "psd" | "mp3" | "wav" | "flac" | "ape" | "aac" | "m4a" | "ogg" | "wma" | "mid"
        | "midi" | "amr" => "media",
        "zip" | "rar" | "7z" | "tar" | "gz" | "tgz" | "bz2" | "xz" | "iso" | "cab" | "exe" | "msi"
        | "msix" | "appx" => "pack",
        "txt" | "md" | "markdown" => "note",
        "csv" | "tsv" => "data",
        _ => "other",
    }
}

fn lower_ext(path: &Path) -> String {
    path.extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

/// 判断磁盘上的一个条目该归哪条规则。快捷方式解析到真实目标再决定。
fn classify_path(path: &Path) -> &'static str {
    if let Ok(md) = std::fs::metadata(path) {
        if md.is_dir() {
            return "folder";
        }
    }
    let ext = lower_ext(path);
    match ext.as_str() {
        "lnk" => match resolve_lnk(path) {
            LinkTarget::Folder => "folder",
            LinkTarget::App => "app",
            LinkTarget::File(e) => kind_by_ext(e.trim_start_matches('.')),
            LinkTarget::Namespace => "other",
            LinkTarget::Unknown => "app",
        },
        "url" => "app",
        other => kind_by_ext(other),
    }
}

/// 桌面显示名 → 磁盘路径。显示名可能省掉了扩展名，也可能来自公共桌面。
fn resolve_item_file(name: &str, dirs: &[PathBuf]) -> Option<PathBuf> {
    if name.is_empty() {
        return None;
    }
    for d in dirs {
        let direct = d.join(name);
        if direct.exists() {
            return Some(direct);
        }
        for suffix in [".lnk", ".url"] {
            let p = d.join(format!("{name}{suffix}"));
            if p.exists() {
                return Some(p);
            }
        }
    }
    None
}

fn mtime_of(path: &Path) -> i64 {
    std::fs::metadata(path)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn icon_url_for_file(path: &Path) -> Option<String> {
    icons::icon_for_path(&path.to_string_lossy()).and_then(|i| icons::png_data_url(&i))
}

/// 已知文件夹显示名 → PNG data URL 映射（此电脑、回收站、控制面板、网络…）。
fn system_icon_map() -> HashMap<String, String> {
    let mut map = HashMap::new();
    for (name, icon) in icons::known_folder_icons() {
        if let Some(url) = icons::png_data_url(&icon) {
            map.insert(name, url);
        }
    }
    map
}

/// 系统文件夹（此电脑、回收站、控制面板、网络）的本地化显示名。
fn system_names() -> Vec<String> {
    let ids = [&FOLDERID_COMPUTER, &FOLDERID_RECYCLE_BIN, &FOLDERID_CONTROL_PANEL, &FOLDERID_NETWORK];
    let mut out = Vec::new();
    for rfid in ids {
        if let Some(n) = known_folder_display_name(rfid) {
            let n = n.trim().to_string();
            if !n.is_empty() {
                out.push(n);
            }
        }
    }
    out
}

fn mode_of(values: impl Iterator<Item = i32>) -> i32 {
    let mut counts: HashMap<i32, usize> = HashMap::new();
    let mut best = 0i32;
    let mut best_n = 0usize;
    for v in values {
        let c = counts.entry(v).or_insert(0);
        *c += 1;
        if *c > best_n {
            best_n = *c;
            best = v;
        }
    }
    best
}

// ── 扫描桌面 ─────────────────────────────────────────────────────────

pub fn scan() -> Result<ScanOut, String> {
    unsafe {
        let d = Desktop::open()?;
        let n = d.count();
        if n < 0 {
            return Err("读取桌面图标数量失败".into());
        }
        let style = d.style();
        let auto_arrange = (style & LVS_AUTOARRANGE) != 0;
        let snap_to_grid = (d.ext_style() & LVS_EX_SNAPTOGRID) != 0;
        let (cw, ch) = d.spacing();
        let (cw, ch) = (cw.max(1), ch.max(1));
        let work = d.work;
        let origin = d.origin;

        let dirs: Vec<PathBuf> = [known_folder_path(&FOLDERID_DESKTOP), known_folder_path(&FOLDERID_PUBLIC_DESKTOP)]
            .into_iter()
            .flatten()
            .collect();
        let sys_icons = system_icon_map();
        let sys_names = system_names();

        let mut items: Vec<ItemOut> = Vec::new();
        let mut skipped = 0usize;

        for i in 0..n {
            let p = d.pos(i);
            let name = d.name(i);
            let sx = p.x + origin.x;
            let sy = p.y + origin.y;
            // 只整理落在主屏工作区内的图标，其他显示器上的保持不动
            if sx < work.left || sy < work.top || sx >= work.right || sy >= work.bottom {
                skipped += 1;
                continue;
            }
            let rx = sx - work.left;
            let ry = sy - work.top;

            let file = resolve_item_file(&name, &dirs);
            let is_sys_name = sys_names.iter().any(|n| n == &name);
            let (kind, ext, path, mtime, icon): (&str, String, Option<PathBuf>, i64, Option<String>) =
                if let Some(file) = file {
                    let is_dir = file.is_dir();
                    let mut k = if is_dir { "folder" } else { classify_path(&file) };
                    // 桌面上的“此电脑 / 回收站”等可能是指向命名空间的 .lnk，按显示名认回系统图标
                    if is_sys_name && lower_ext(&file) == "lnk" {
                        k = "sys";
                    }
                    let ext = if is_dir { String::new() } else { lower_ext(&file) };
                    let mt = mtime_of(&file);
                    let icon = if k == "sys" {
                        sys_icons.get(&name).cloned().or_else(|| icon_url_for_file(&file))
                    } else {
                        icon_url_for_file(&file)
                    };
                    (k, ext, Some(file), mt, icon)
                } else if is_sys_name {
                    ("sys", String::new(), None, 0, sys_icons.get(&name).cloned())
                } else {
                    ("other", String::new(), None, 0, None)
                };

            items.push(ItemOut {
                index: i,
                name,
                kind: kind.to_string(),
                ext,
                mtime,
                path: path.map(|p| p.to_string_lossy().to_string()),
                icon,
                x: rx,
                y: ry,
            });
        }

        // 反推网格原点（相对于工作区）
        let (ox, oy) = if items.is_empty() {
            (0, 0)
        } else {
            let ox = mode_of(items.iter().map(|it| it.x.rem_euclid(cw)));
            let oy = mode_of(items.iter().map(|it| it.y.rem_euclid(ch)));
            (ox, oy)
        };
        let cols = if work.right - work.left > ox { (work.right - work.left - 1 - ox) / cw + 1 } else { 1 };
        let rows = if work.bottom - work.top > oy { (work.bottom - work.top - 1 - oy) / ch + 1 } else { 1 };

        Ok(ScanOut {
            work: WorkOut { w: work.right - work.left, h: work.bottom - work.top },
            grid: GridOut { cw, ch, ox, oy, cols: cols.max(1), rows: rows.max(1) },
            auto_arrange,
            snap_to_grid,
            total: n as usize,
            skipped,
            items,
            can_undo: false,
            undo_snapshot: None,
        })
    }
}

// ── 应用布局 ─────────────────────────────────────────────────────────

pub fn apply_moves(moves: &[MoveIn]) -> Result<(ApplyOut, SavedSnapshot), String> {
    unsafe {
        let d = Desktop::open()?;
        let n = d.count();
        if n < 0 {
            return Err("读取桌面图标数量失败".into());
        }
        let (cw, ch) = d.spacing();
        let (cw, ch) = (cw.max(1), ch.max(1));

        // 先校验：索引还在、名字对得上（桌面可能刚发生变化）
        for m in moves {
            if m.index < 0 || m.index >= n {
                return Err("桌面图标已经变化，请刷新后重试".into());
            }
            if d.name(m.index) != m.name {
                return Err(format!("桌面图标「{}」已经变化，请刷新后重试", m.name));
            }
        }

        let work = d.work;
        let origin = d.origin;
        let style = d.style();
        let was_auto = (style & LVS_AUTOARRANGE) != 0;

        // 开着“自动排列”时无法自由摆放：临时关掉，保持关闭，否则 Windows 会重新排回去
        if was_auto {
            SetWindowLongPtrW(d.hwnd, GWL_STYLE, style & !LVS_AUTOARRANGE);
            std::thread::sleep(std::time::Duration::from_millis(180));
        }

        // 关掉自动排列后位置会重新吸附，等稳定后再拍快照
        let mut snapshot = SavedSnapshot { originally_auto: was_auto, items: Vec::new() };
        for i in 0..n {
            let p = d.pos(i);
            let nm = d.name(i);
            snapshot.items.push(SavedItem {
                index: i,
                name: nm,
                x: p.x + origin.x - work.left,
                y: p.y + origin.y - work.top,
            });
        }

        for m in moves {
            let lvx = work.left + m.x - origin.x;
            let lvy = work.top + m.y - origin.y;
            d.set_pos(m.index, lvx, lvy);
        }
        std::thread::sleep(std::time::Duration::from_millis(180));

        let mut moved = Vec::with_capacity(moves.len());
        let mut mismatched = 0usize;
        for m in moves {
            let p = d.pos(m.index);
            let rx = p.x + origin.x - work.left;
            let ry = p.y + origin.y - work.top;
            // 网格吸附最多让位置偏半个格子，超出说明没生效
            if (rx - m.x).abs() > cw / 2 + 2 || (ry - m.y).abs() > ch / 2 + 2 {
                mismatched += 1;
            }
            moved.push(SnapItem { index: m.index, name: m.name.clone(), x: rx, y: ry });
        }

        let snapshot_out: Vec<SnapItem> = snapshot
            .items
            .iter()
            .map(|s| SnapItem { index: s.index, name: s.name.clone(), x: s.x, y: s.y })
            .collect();

        let out = ApplyOut {
            applied: moved.len(),
            mismatched,
            moved,
            snapshot: snapshot_out,
            auto_arrange_cleared: was_auto,
        };
        Ok((out, snapshot))
    }
}

// ── 撤销：恢复快照 ───────────────────────────────────────────────────

pub fn restore(snap: &SavedSnapshot) -> Result<usize, String> {
    unsafe {
        let d = Desktop::open()?;
        let n = d.count();
        if n < 0 {
            return Err("读取桌面图标数量失败".into());
        }
        let work = d.work;
        let origin = d.origin;

        // 索引优先，名字兜底（桌面顺序可能已变）
        let mut by_name: HashMap<String, i32> = HashMap::new();
        for i in 0..n {
            by_name.entry(d.name(i)).or_insert(i);
        }

        let mut restored = 0usize;
        for it in &snap.items {
            let idx = if it.index < n && d.name(it.index) == it.name {
                Some(it.index)
            } else {
                by_name.get(&it.name).copied()
            };
            if let Some(idx) = idx {
                let lvx = work.left + it.x - origin.x;
                let lvy = work.top + it.y - origin.y;
                if d.set_pos(idx, lvx, lvy) {
                    restored += 1;
                }
            }
        }
        std::thread::sleep(std::time::Duration::from_millis(180));

        if snap.originally_auto {
            let style = d.style();
            SetWindowLongPtrW(d.hwnd, GWL_STYLE, style | LVS_AUTOARRANGE);
            std::thread::sleep(std::time::Duration::from_millis(180));
        }
        Ok(restored)
    }
}
