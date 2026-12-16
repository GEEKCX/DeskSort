mod config;
mod desktop;
mod history;
mod icons;
mod win32;

use config::DeskConfig;
use desktop::{ApplyOut, MetricsOut, MoveIn, SavedSnapshot, ScanOut, UndoOut};
use history::HistoryEntry;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{Manager, State};

/// 桌面整理的状态与动作核心（不依赖 Tauri，可在命令行测试里直接驱动）。
struct Core {
    snapshot: Mutex<Option<SavedSnapshot>>,
    snapshot_file: Option<PathBuf>,
}

fn default_snapshot_file() -> Option<PathBuf> {
    if let Some(dir) = std::env::var_os("DESKSORT_STATE_DIR") {
        return Some(PathBuf::from(dir).join("snapshot.json"));
    }
    std::env::var_os("APPDATA").map(|p| PathBuf::from(p).join("DeskSort").join("snapshot.json"))
}

fn snapshot_to_items(snap: &SavedSnapshot, grid: &desktop::GridOut, work: &desktop::WorkOut) -> Vec<desktop::SnapItem> {
    // 桌面缩放或改分辨率后，把快照位置换算到当前网格并夹在工作区内，预览里的“整理前”也不会飞出屏幕
    desktop::mapped_snapshot_items(snap, grid, work)
}

impl Core {
    fn with_file(snapshot_file: Option<PathBuf>) -> Core {
        let snapshot = snapshot_file
            .as_ref()
            .and_then(|p| std::fs::read_to_string(p).ok())
            .and_then(|text| serde_json::from_str::<SavedSnapshot>(&text).ok());
        Core { snapshot: Mutex::new(snapshot), snapshot_file }
    }

    fn new() -> Core {
        let file = default_snapshot_file();
        // 升级自旧版本：把仅存的一份撤销快照认成一条历史
        history::migrate_legacy(file.as_ref());
        Core::with_file(file)
    }

    fn scan(&self) -> Result<ScanOut, String> {
        let mut out = desktop::scan()?;
        if let Ok(guard) = self.snapshot.lock() {
            if let Some(snap) = guard.as_ref() {
                out.can_undo = true;
                out.undo_snapshot = Some(snapshot_to_items(snap, &out.grid, &out.work));
            }
        }
        Ok(out)
    }

    fn apply(&self, moves: &[MoveIn]) -> Result<ApplyOut, String> {
        if moves.is_empty() {
            return Err("没有可整理的图标".into());
        }
        let (out, snap) = desktop::apply_moves(moves)?;
        if let Some(path) = &self.snapshot_file {
            if let Some(dir) = path.parent() {
                let _ = std::fs::create_dir_all(dir);
            }
            if let Ok(text) = serde_json::to_string(&snap) {
                let _ = std::fs::write(path, text);
            }
        }
        if let Ok(mut guard) = self.snapshot.lock() {
            *guard = Some(snap.clone());
        }
        // 时间线额外留一份，支持回到更早的整理
        let _ = history::add(&snap, out.applied);
        Ok(out)
    }

    fn undo(&self) -> Result<UndoOut, String> {
        let snap = match self.snapshot.lock() {
            Ok(guard) => guard.clone(),
            Err(_) => None,
        }
        .ok_or("没有可以撤销的整理")?;
        let restored = desktop::restore(&snap)?;
        if let Some(path) = &self.snapshot_file {
            let _ = std::fs::remove_file(path);
        }
        if let Ok(mut guard) = self.snapshot.lock() {
            *guard = None;
        }
        history::remove_last();
        Ok(UndoOut { restored })
    }

    fn list_history(&self) -> Vec<HistoryEntry> {
        history::list()
    }

    fn restore_history(&self, id: &str) -> Result<UndoOut, String> {
        // 直接按目标快照落位即可：history::restore 会同时作废该条之后的记录
        let restored = history::restore(id)?;
        if let Some(path) = &self.snapshot_file {
            let _ = std::fs::remove_file(path);
        }
        if let Ok(mut guard) = self.snapshot.lock() {
            *guard = None;
        }
        Ok(UndoOut { restored })
    }
}

struct AppState {
    core: Core,
}

#[tauri::command]
fn scan_desktop(state: State<'_, AppState>) -> Result<ScanOut, String> {
    state.core.scan()
}

#[tauri::command]
fn desk_metrics() -> Result<MetricsOut, String> {
    desktop::metrics()
}

#[tauri::command]
fn apply_layout(state: State<'_, AppState>, moves: Vec<MoveIn>) -> Result<ApplyOut, String> {
    state.core.apply(&moves)
}

#[tauri::command]
fn undo_layout(state: State<'_, AppState>) -> Result<UndoOut, String> {
    state.core.undo()
}

/// 时间线：列出最近 10 次整理（新 → 旧）
#[tauri::command]
fn list_history(state: State<'_, AppState>) -> Result<Vec<HistoryEntry>, String> {
    Ok(state.core.list_history())
}

/// 回到某次整理之前（同时作废那次之后的记录）
#[tauri::command]
fn restore_history(state: State<'_, AppState>, id: String) -> Result<UndoOut, String> {
    state.core.restore_history(&id)
}

#[tauri::command]
fn clear_history() -> Result<(), String> {
    history::clear()
}

/// 读取用户设置（场景、规则顺序、分组偏好、图钉）。首次启动时返回默认值。
#[tauri::command]
fn load_config() -> Result<DeskConfig, String> {
    config::load()
}

/// 保存用户设置，落盘到 %APPDATA%\DeskSort\config.json。
#[tauri::command]
fn save_config(cfg: DeskConfig) -> Result<(), String> {
    config::save(&cfg)
}

/// 命令行自检：确认设置能写入、读回，且图钉与场景顺序完整保留。
pub fn self_test_config() -> Result<String, String> {
    let dir = std::env::temp_dir().join(format!("desksort_config_{}", std::process::id()));
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    std::env::set_var("DESKSORT_STATE_DIR", &dir);
    let file = dir.join("config.json");
    let _ = std::fs::remove_file(&file);

    let mut cfg = DeskConfig::default();
    cfg.scene = "material".into();
    cfg.gap = "loose".into();
    cfg.show_zones = false;
    cfg.pinned = vec!["回收站".into(), "选题资料".into()];
    if let Some(v) = cfg.orders.get_mut("material") {
        v.swap(0, 1);
    }
    config::save(&cfg)?;
    let back = config::load()?;

    let mut report = String::new();
    report.push_str(&format!(
        "[save] file_exists={} scene={} gap={} zones={} pinned={:?}\n",
        file.exists(), cfg.scene, cfg.gap, cfg.show_zones, cfg.pinned
    ));
    report.push_str(&format!(
        "[load] scene={} gap={} zones={} pinned={:?} order0={}\n",
        back.scene, back.gap, back.show_zones, back.pinned,
        back.orders.get("material").and_then(|v| v.first()).cloned().unwrap_or_default()
    ));
    let ok = back.scene == cfg.scene
        && back.gap == cfg.gap
        && back.show_zones == cfg.show_zones
        && back.pinned == cfg.pinned
        && back.orders.get("material").and_then(|v| v.first())
            == cfg.orders.get("material").and_then(|v| v.first());
    let _ = std::fs::remove_dir_all(&dir);
    if ok {
        Ok(report)
    } else {
        Err(format!("设置自检未通过：\n{report}"))
    }
}

/// 命令行自检：时间线写入两条、读回、撤销移除一条、清空（不动真实桌面）。
pub fn self_test_history() -> Result<String, String> {
    let dir = std::env::temp_dir().join(format!("desksort_history_{}", std::process::id()));
    let _ = std::fs::create_dir_all(&dir);
    std::env::set_var("DESKSORT_STATE_DIR", &dir);
    history::clear()?;
    let snap = SavedSnapshot {
        originally_auto: false,
        items: vec![desktop::SavedItem { index: 0, name: "示例".into(), x: 0, y: 0 }],
        grid: None,
    };
    history::add(&snap, 1)?;
    history::add(&snap, 2)?;
    let entries = history::list();
    if entries.len() != 2 || entries[0].moved != 2 {
        return Err(format!("时间线读回异常：{entries:?}"));
    }
    history::remove_last();
    let entries = history::list();
    if entries.len() != 1 || entries[0].moved != 1 {
        return Err(format!("撤销后时间线异常：{entries:?}"));
    }
    history::clear()?;
    let report = format!("[history] added=2 listed={} after_undo=1 cleared_empty={}", 2, history::list().is_empty());
    let _ = std::fs::remove_dir_all(&dir);
    Ok(report)
}

/// 命令行调试：把当前桌面扫描结果打印成 JSON（不启动窗口）。
pub fn dump_scan_json() -> Result<String, String> {
    let out = Core::new().scan()?;
    serde_json::to_string_pretty(&out).map_err(|e| e.to_string())
}

/// 命令行自检：把前 8 个非系统图标整体右移 9 列，核对写入结果，再撤销并确认回到原状。
pub fn self_test_roundtrip() -> Result<String, String> {
    let before = desktop::scan()?;
    if before.items.is_empty() {
        return Err("桌面没有可整理的图标".into());
    }
    let grid = before.grid;
    let mut moves = Vec::new();
    for it in before
        .items
        .iter()
        .filter(|it| it.kind != "sys" && it.x + grid.cw <= before.work.w && it.y + grid.ch <= before.work.h)
        .take(8)
    {
        let cx = ((it.x - grid.ox) / grid.cw).clamp(0, grid.cols - 1);
        let cy = ((it.y - grid.oy) / grid.ch).clamp(0, grid.rows - 1);
        moves.push(desktop::MoveIn {
            index: it.index,
            name: it.name.clone(),
            x: grid.ox + (cx + 9).min(grid.cols - 1) * grid.cw,
            y: grid.oy + cy * grid.ch,
        });
    }
    let mut report = String::new();
    report.push_str(&format!(
        "[before] work={}x{} grid={}x{} origin=({},{}) auto={} items={}\n",
        before.work.w, before.work.h, grid.cols, grid.rows, grid.ox, grid.oy, before.auto_arrange, before.items.len()
    ));

    let (out, snap) = desktop::apply_moves(&moves)?;
    report.push_str(&format!(
        "[apply] applied={} mismatched={} autoCleared={}\n",
        out.applied, out.mismatched, out.auto_arrange_cleared
    ));
    for m in &out.moved {
        let want = moves.iter().find(|x| x.index == m.index).unwrap();
        report.push_str(&format!(
            "  #{} {} 目标({},{}) 实际({},{})\n",
            m.index, m.name, want.x, want.y, m.x, m.y
        ));
    }
    let after = desktop::scan()?;
    report.push_str(&format!(
        "[after apply] grid={}x{} origin=({},{}) auto={}\n",
        after.grid.cols, after.grid.rows, after.grid.ox, after.grid.oy, after.auto_arrange
    ));

    let restored = desktop::restore(&snap)?;
    let back = desktop::scan()?;
    let mut diffs = 0;
    for old in &before.items {
        if let Some(now) = back.items.iter().find(|x| x.index == old.index && x.name == old.name) {
            if (now.x, now.y) != (old.x, old.y) {
                diffs += 1;
                report.push_str(&format!(
                    "  diff #{} {} 原({},{}) 现({},{})\n",
                    old.index, old.name, old.x, old.y, now.x, now.y
                ));
            }
        }
    }
    report.push_str(&format!(
        "[undo] restored={} auto={} grid={}x{} origin=({},{}) 与整理前位置不一致={}\n",
        restored, back.auto_arrange, back.grid.cols, back.grid.rows, back.grid.ox, back.grid.oy, diffs
    ));
    Ok(report)
}

/// 命令行自检：把所有图标整体按网格平移一列（目标格全部被别的图标占用），
/// 验证 snapToGrid 开启时落位仍精确到位、无“挤压错位”，随后撤销还原。
/// 这直接复现用户报告的“整理后对不上 / 出现空缺”场景。
pub fn self_test_swap() -> Result<String, String> {
    let before = desktop::scan()?;
    if before.items.len() < 2 {
        return Err("桌面图标太少，无法自检".into());
    }
    let grid = before.grid;
    let mut moves = Vec::new();
    for it in &before.items {
        if it.x + grid.cw > before.work.w {
            continue;
        }
        moves.push(desktop::MoveIn {
            index: it.index,
            name: it.name.clone(),
            x: it.x + grid.cw,
            y: it.y,
        });
    }
    if moves.is_empty() {
        return Err("没有可平移的图标".into());
    }

    let mut report = String::new();
    report.push_str(&format!(
        "[before] items={} grid={}x{} snapToGrid={} auto={}\n",
        before.items.len(), grid.cols, grid.rows, before.snap_to_grid, before.auto_arrange
    ));

    let (out, snap) = desktop::apply_moves(&moves)?;
    let exact = moves
        .iter()
        .zip(out.moved.iter())
        .filter(|(want, got)| (want.x - got.x).abs() <= 2 && (want.y - got.y).abs() <= 2)
        .count();
    report.push_str(&format!(
        "[apply] applied={} mismatched={} exact={}/{}\n",
        out.applied, out.mismatched, exact, moves.len()
    ));

    desktop::restore(&snap)?;
    let back = desktop::scan()?;
    let mut diffs = 0;
    for old in &before.items {
        if let Some(now) = back.items.iter().find(|x| x.index == old.index && x.name == old.name) {
            if (now.x, now.y) != (old.x, old.y) {
                diffs += 1;
            }
        }
    }
    report.push_str(&format!("[undo] 与整理前位置不一致={}\n", diffs));

    if out.mismatched > 0 || exact < moves.len() || diffs > 0 {
        return Err(format!("自检未通过：{}\n", report));
    }
    Ok(report)
}

/// 命令行自检：模拟「应用命令 → 快照落盘 → 重启后读取 → 撤销」的完整流程。
pub fn self_test_flow() -> Result<String, String> {
    let dir = std::env::temp_dir().join(format!("desksort_flow_{}", std::process::id()));
    let _ = std::fs::create_dir_all(&dir);
    let file = dir.join("snapshot.json");
    let _ = std::fs::remove_file(&file);

    let before = desktop::scan()?;
    if before.items.is_empty() {
        return Err("桌面没有可整理的图标".into());
    }
    let grid = before.grid;
    let mut moves = Vec::new();
    for it in before
        .items
        .iter()
        .filter(|it| it.kind != "sys" && it.x + grid.cw <= before.work.w && it.y + grid.ch <= before.work.h)
        .take(6)
    {
        let cx = ((it.x - grid.ox) / grid.cw).clamp(0, grid.cols - 1);
        let cy = ((it.y - grid.oy) / grid.ch).clamp(0, grid.rows - 1);
        moves.push(desktop::MoveIn {
            index: it.index,
            name: it.name.clone(),
            x: grid.ox + (cx + 9).min(grid.cols - 1) * grid.cw,
            y: grid.oy + cy * grid.ch,
        });
    }
    let mut report = String::new();

    // 1) 首次启动：整理 + 快照落盘
    let core = Core::with_file(Some(file.clone()));
    let out = core.apply(&moves)?;
    report.push_str(&format!(
        "[1 apply] applied={} mismatched={} autoCleared={} snapshot_exists={}\n",
        out.applied, out.mismatched, out.auto_arrange_cleared, file.exists()
    ));
    let scan_after_apply = core.scan()?;
    report.push_str(&format!(
        "[1 scan] auto={} canUndo={} undoSnapshot={}\n",
        scan_after_apply.auto_arrange,
        scan_after_apply.can_undo,
        scan_after_apply.undo_snapshot.as_ref().map(|v| v.len()).unwrap_or(0)
    ));

    // 2) 模拟重启：新建 Core 从磁盘读回快照
    let core2 = Core::with_file(Some(file.clone()));
    let scan_restarted = core2.scan()?;
    report.push_str(&format!(
        "[2 restart] canUndo={} undoSnapshot={} auto={}\n",
        scan_restarted.can_undo,
        scan_restarted.undo_snapshot.as_ref().map(|v| v.len()).unwrap_or(0),
        scan_restarted.auto_arrange
    ));

    // 3) 撤销：恢复位置、恢复自动排列、清掉快照
    let undo = core2.undo()?;
    let after = core2.scan()?;
    let mut diffs = 0;
    for old in &before.items {
        if let Some(now) = after.items.iter().find(|x| x.index == old.index && x.name == old.name) {
            if (now.x, now.y) != (old.x, old.y) {
                diffs += 1;
            }
        }
    }
    report.push_str(&format!(
        "[3 undo] restored={} auto={} canUndo={} snapshot_exists={} 与整理前位置不一致={}\n",
        undo.restored, after.auto_arrange, after.can_undo, file.exists(), diffs
    ));
    let _ = std::fs::remove_dir_all(&dir);
    Ok(report)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppState { core: Core::new() })
        .invoke_handler(tauri::generate_handler![
            scan_desktop, desk_metrics, apply_layout, undo_layout,
            list_history, restore_history, clear_history,
            load_config, save_config
        ])
        .setup(|app| {
            #[cfg(target_os = "windows")]
            {
                if let Some(win) = app.get_webview_window("main") {
                    if let Ok(hwnd) = win.hwnd() {
                        win32::dress_window(hwnd.0 as *mut std::ffi::c_void);
                    }
                }
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
