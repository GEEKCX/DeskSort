//! 桌序执行层探针：只读枚举桌面图标；可选 `--swap-test` 把最后一个图标临时挪动再复位。
//! 编译：rustc --edition 2021 -O tools/probe.rs -o "$TEMP/desksort_probe.exe"

#[path = "../src-tauri/src/win32.rs"]
mod win32;

use std::ffi::c_void;
use win32::*;

const LVM_GETEXTENDEDSTYLE: u32 = 0x1037;
const LVS_EX_SNAPTOGRID: u32 = 0x00080000;

struct Api {
    hwnd: HWND,
    pid: u32,
    proc: HANDLE,
    mem: *mut c_void,
    mem_size: usize,
}

impl Api {
    unsafe fn new() -> Option<Api> {
        let hwnd = find_desktop_listview()?;
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut pid);
        let proc = OpenProcess(
            PROCESS_VM_OPERATION | PROCESS_VM_READ | PROCESS_VM_WRITE | PROCESS_QUERY_INFORMATION,
            0,
            pid,
        );
        if proc.is_null() {
            eprintln!("OpenProcess failed: {}", std::io::Error::last_os_error());
            return None;
        }
        // 4K 足够：LVITEMW + 512 wchar 文本
        let mem_size = 4096;
        let mem = VirtualAllocEx(proc, std::ptr::null_mut(), mem_size, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE);
        if mem.is_null() {
            eprintln!("VirtualAllocEx failed: {}", std::io::Error::last_os_error());
            return None;
        }
        Some(Api { hwnd, pid, proc, mem, mem_size })
    }

    unsafe fn count(&self) -> i32 {
        self.send(LVM_GETITEMCOUNT, 0, 0) as i32
    }

    unsafe fn send(&self, msg: u32, w: usize, l: isize) -> isize {
        let mut res: usize = 0;
        let ok = SendMessageTimeoutW(self.hwnd, msg, w, l, SMTO_ABORTIFHUNG, 2000, &mut res);
        if ok == 0 {
            eprintln!("SendMessageTimeoutW(0x{msg:x}) failed");
        }
        res as isize
    }

    unsafe fn name(&self, i: i32) -> String {
        let text_cap = 512usize;
        let hdr = std::mem::size_of::<LVITEMW>();
        let mut item: LVITEMW = zeroed();
        item.mask = LVIF_TEXT;
        item.i_item = i;
        item.i_sub_item = 0;
        item.psz_text = (self.mem as usize + hdr) as *mut u16;
        item.cch_text_max = text_cap as i32;
        let mut written = 0usize;
        WriteProcessMemory(self.proc, self.mem, &item as *const _ as *const c_void, hdr, &mut written);
        self.send(LVM_GETITEMW, 0, self.mem as isize);
        let mut buf = vec![0u16; text_cap];
        ReadProcessMemory(self.proc, (self.mem as usize + hdr) as *const c_void, buf.as_mut_ptr() as *mut c_void, text_cap * 2, &mut written);
        let len = buf.iter().position(|&c| c == 0).unwrap_or(0);
        String::from_utf16_lossy(&buf[..len])
    }

    unsafe fn pos(&self, i: i32) -> POINT {
        let mut p = POINT::default();
        let mut got = 0usize;
        self.send(LVM_GETITEMPOSITION, i as usize, self.mem as isize);
        ReadProcessMemory(self.proc, self.mem as *const c_void, &mut p as *mut POINT as *mut c_void, 8, &mut got);
        p
    }

    unsafe fn set_pos(&self, i: i32, x: i32, y: i32) -> isize {
        let lp = ((y & 0xffff) << 16) | (x & 0xffff);
        self.send(LVM_SETITEMPOSITION, i as usize, lp as isize)
    }

    unsafe fn spacing(&self) -> (i32, i32) {
        let r = self.send(LVM_GETITEMSPACING, 0, 0) as u32;
        ((r & 0xffff) as i32, ((r >> 16) & 0xffff) as i32)
    }

    unsafe fn ext_style(&self) -> u32 {
        self.send(LVM_GETEXTENDEDSTYLE, 0, 0) as u32
    }

    unsafe fn style(&self) -> isize {
        GetWindowLongPtrW(self.hwnd, GWL_STYLE)
    }

    unsafe fn rects(&self) -> ((i32, i32, i32, i32), (i32, i32)) {
        #[link(name = "user32")]
        extern "system" {
            fn GetWindowRect(h: HWND, r: *mut RECT) -> BOOL;
            fn GetClientRect(h: HWND, r: *mut RECT) -> BOOL;
        }
        let mut wr = RECT::default();
        let mut cr = RECT::default();
        GetWindowRect(self.hwnd, &mut wr);
        GetClientRect(self.hwnd, &mut cr);
        ((wr.left, wr.top, wr.right, wr.bottom), (cr.right, cr.bottom))
    }

    unsafe fn free(self) {
        if !self.mem.is_null() {
            VirtualFreeEx(self.proc, self.mem, 0, MEM_RELEASE);
        }
        CloseHandle(self.proc);
    }
}

unsafe fn find_desktop_listview() -> Option<HWND> {
    let def = wide("SHELLDLL_DefView");
    let sys = wide("SysListView32");
    let progman = FindWindowW(wide("Progman").as_ptr(), std::ptr::null());
    let mut defview = FindWindowExW(progman, std::ptr::null_mut(), def.as_ptr(), std::ptr::null());
    if defview.is_null() {
        let mut tops: Vec<HWND> = Vec::new();
        unsafe extern "system" fn cb(h: HWND, l: LPARAM) -> BOOL {
            let v = &mut *(l as *mut Vec<HWND>);
            v.push(h);
            1
        }
        EnumWindows(Some(cb), &mut tops as *mut _ as LPARAM);
        for h in tops {
            let dv = FindWindowExW(h, std::ptr::null_mut(), def.as_ptr(), std::ptr::null());
            if !dv.is_null() {
                defview = dv;
                break;
            }
        }
    }
    if defview.is_null() {
        eprintln!("SHELLDLL_DefView not found");
        return None;
    }
    let lv = FindWindowExW(defview, std::ptr::null_mut(), sys.as_ptr(), std::ptr::null());
    if lv.is_null() {
        eprintln!("SysListView32 not found");
    }
    Some(lv)
}

fn main() {
    unsafe {
        #[link(name = "user32")]
        extern "system" {
            fn SetProcessDpiAwarenessContext(v: isize) -> BOOL;
        }
        // PER_MONITOR_AWARE_V2
        SetProcessDpiAwarenessContext(-4isize);
    }
    let swap_test = std::env::args().any(|a| a == "--swap-test");
    unsafe {
        {
            #[link(name = "user32")]
            extern "system" {
                fn EnumDisplayMonitors(hdc: HDC, clip: *const RECT, cb: Option<unsafe extern "system" fn(HANDLE, HDC, *mut RECT, LPARAM) -> BOOL>, l: LPARAM) -> BOOL;
            }
            unsafe extern "system" fn mcb(m: HANDLE, _h: HDC, r: *mut RECT, l: LPARAM) -> BOOL {
                let rect = *r;
                let v = &mut *(l as *mut Vec<(i32, i32, i32, i32)>);
                v.push((rect.left, rect.top, rect.right, rect.bottom));
                1
            }
            let mut v: Vec<(i32, i32, i32, i32)> = Vec::new();
            EnumDisplayMonitors(std::ptr::null_mut(), std::ptr::null(), Some(mcb), &mut v as *mut _ as LPARAM);
            println!("monitors={:?}", v);
        }
        let api = match Api::new() {
            Some(a) => a,
            None => std::process::exit(1),
        };
        let n = api.count();
        let style = api.style();
        let ext = api.ext_style();
        let (sx, sy) = api.spacing();
        let (work, origin) = work_area_and_origin(api.hwnd);
        println!("listview hwnd={:?} pid={}", api.hwnd, api.pid);
        println!("count={n} style=0x{:x} autoArrange={} snapToGrid={}", style, (style & LVS_AUTOARRANGE) != 0, (ext & LVS_EX_SNAPTOGRID) != 0);
        println!("spacing=({sx},{sy}) work=({},{},{},{}) lv_origin_screen=({},{})", work.left, work.top, work.right, work.bottom, origin.x, origin.y);
        let (wr, cr) = api.rects();
        let mut hp = POINT { x: 0, y: 0 };
        ClientToScreen(api.hwnd, &mut hp);
        println!("window_rect=({},{},{},{}) client=({}x{}) client_origin=({},{})", wr.0, wr.1, wr.2, wr.3, cr.0, cr.1, hp.x, hp.y);
        for i in 0..n {
            let p = api.pos(i);
            let name = api.name(i);
            println!("{i:>3} lv=({:>5},{:>5}) screen=({:>5},{:>5}) {}", p.x, p.y, p.x + hp.x, p.y + hp.y, name);
        }
        if std::env::args().any(|a| a == "--snap-test") {
            let orig_style = api.style();
            if (orig_style & LVS_AUTOARRANGE) != 0 {
                SetWindowLongPtrW(api.hwnd, GWL_STYLE, orig_style & !LVS_AUTOARRANGE);
                std::thread::sleep(std::time::Duration::from_millis(200));
            }
            let before: Vec<POINT> = (0..n).map(|i| api.pos(i)).collect();
            println!("[snap] 清自动排列后位置残差:");
            let mut xs = std::collections::BTreeMap::new();
            let mut ys = std::collections::BTreeMap::new();
            for p in &before { *xs.entry(p.x.rem_euclid(sx)).or_insert(0) += 1; *ys.entry(p.y.rem_euclid(sy)).or_insert(0) += 1; }
            println!("  x mod {} = {:?}", sx, xs);
            println!("  y mod {} = {:?}", sy, ys);
            let target = n - 1;
            let orig = before[target as usize];
            for (tx, ty) in [(1200i32, 1100i32), (17, 1020), (0, 1018), (10, 1030), (17 + 93*3, 20 + 125*8)] {
                api.set_pos(target, tx, ty);
                std::thread::sleep(std::time::Duration::from_millis(120));
                let got = api.pos(target);
                println!("[snap] set ({},{}) -> 读回 ({},{})", tx, ty, got.x, got.y);
            }
            api.set_pos(target, orig.x, orig.y);
            std::thread::sleep(std::time::Duration::from_millis(120));
            let back = api.pos(target);
            println!("[snap] 复位 ({},{}) -> 读回 ({},{})", orig.x, orig.y, back.x, back.y);
            SetWindowLongPtrW(api.hwnd, GWL_STYLE, orig_style);
            std::thread::sleep(std::time::Duration::from_millis(150));
            println!("[snap] 恢复自动排列 style=0x{:x}", api.style());
        }
        if swap_test && n >= 1 {
            // 先临时关掉自动排列
            let orig_style = api.style();
            if (orig_style & LVS_AUTOARRANGE) != 0 {
                let ns = orig_style & !LVS_AUTOARRANGE;
                SetWindowLongPtrW(api.hwnd, GWL_STYLE, ns);
                let now = api.style();
                println!("[swap-test] 关闭自动排列: style 0x{:x} -> 0x{:x} (生效={})", orig_style, now, (now & LVS_AUTOARRANGE) == 0);
            }
            // 选一个普通文件/文件夹（名字不含系统关键字）做移动-复位测试
            let target = (0..n).rev().find(|&i| {
                let nm = api.name(i);
                !matches!(nm.as_str(), "此电脑" | "回收站" | "控制面板" | "网络")
            }).unwrap_or(n - 1);
            let before = api.pos(target);
            let nm = api.name(target);
            // 挪到右侧一列的同排位置（不影响其他图标）
            let tx = before.x + sx;
            let ty = before.y;
            println!("\n[swap-test] 移动 #{target} 「{nm}」 ({},{}) -> ({},{})", before.x, before.y, tx, ty);
            let r = api.set_pos(target, tx, ty);
            std::thread::sleep(std::time::Duration::from_millis(250));
            let moved = api.pos(target);
            println!("  set_pos ret={r} 读回=({},{}) 生效={}", moved.x, moved.y, moved.x == tx && moved.y == ty);
            if moved.x == tx && moved.y == ty {
                let r2 = api.set_pos(target, before.x, before.y);
                std::thread::sleep(std::time::Duration::from_millis(250));
                let back = api.pos(target);
                println!("  复位 ret={r2} 读回=({},{}) 恢复={}", back.x, back.y, back.x == before.x && back.y == before.y);
            }
            // 恢复原样式
            SetWindowLongPtrW(api.hwnd, GWL_STYLE, orig_style);
            std::thread::sleep(std::time::Duration::from_millis(250));
            println!("[swap-test] 恢复自动排列: style=0x{:x}", api.style());
        }
        api.free();
    }
}
