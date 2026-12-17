//! 整理历史：每次整理前的位置单独落盘，最多保留 10 条。
//! 与 snapshot.json（最近一次撤销）并存：撤销只回退最近一条，时间线能回到更早的任意一次。

use crate::desktop::{restore as desktop_restore, SavedSnapshot};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

pub const MAX_ENTRIES: usize = 10;

/// 时间线里的一条记录。只存元信息，真正的坐标快照在 history/<id>.json。
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    /// UNIX 毫秒，同时作为快照文件名
    pub id: String,
    pub ts: i64,
    pub label: String,
    pub moved: usize,
}

fn state_dir() -> PathBuf {
    if let Some(dir) = std::env::var_os("DESKSORT_STATE_DIR") {
        return PathBuf::from(dir);
    }
    std::env::var_os("APPDATA")
        .map(|p| PathBuf::from(p).join("DeskSort"))
        .unwrap_or_else(|| PathBuf::from("."))
}

fn history_dir() -> PathBuf { state_dir().join("history") }
fn index_path() -> PathBuf { history_dir().join("index.json") }
fn snap_path(id: &str) -> PathBuf { history_dir().join(format!("{}.json", id)) }

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn read_index() -> Vec<HistoryEntry> {
    std::fs::read_to_string(index_path())
        .ok()
        .and_then(|t| serde_json::from_str::<Vec<HistoryEntry>>(&t).ok())
        .unwrap_or_default()
}

fn write_index(entries: &[HistoryEntry]) -> Result<(), String> {
    let text = serde_json::to_string_pretty(entries).map_err(|e| e.to_string())?;
    crate::atomic::write(&index_path(), text.as_bytes()).map_err(|e| format!("保存整理记录失败：{e}"))
}

fn write_snap(id: &str, snap: &SavedSnapshot) -> Result<(), String> {
    let text = serde_json::to_string(snap).map_err(|e| e.to_string())?;
    crate::atomic::write(&snap_path(id), text.as_bytes()).map_err(|e| format!("写入整理快照失败：{e}"))
}

fn read_snap(id: &str) -> Result<SavedSnapshot, String> {
    // id 由本模块生成，拒绝路径分隔符，避免读到目录外的文件
    if id.is_empty() || id.contains('/') || id.contains('\\') || id.contains("..") {
        return Err("整理记录编号无效".into());
    }
    let text = std::fs::read_to_string(snap_path(id))
        .map_err(|_| "这条整理记录已经不在了，可能清理过历史".to_string())?;
    serde_json::from_str(&text).map_err(|_| "这条整理记录已损坏，无法还原".to_string())
}

fn drop_entry(id: &str) {
    let _ = std::fs::remove_file(snap_path(id));
}

/// 记录一次整理。超出上限时删掉最早的快照文件。
pub fn add(snap: &SavedSnapshot, moved: usize) -> Result<HistoryEntry, String> {
    std::fs::create_dir_all(history_dir()).map_err(|e| format!("创建整理记录目录失败：{e}"))?;
    let mut entries = read_index();
    // 同一毫秒内连续整理时避免文件名撞车
    let mut ts = now_ms();
    while entries.iter().any(|e| e.id == ts.to_string()) {
        ts += 1;
    }
    let id = ts.to_string();
    write_snap(&id, snap)?;
    let entry = HistoryEntry {
        id,
        ts,
        label: format!("整理 {moved} 个图标"),
        moved,
    };
    entries.push(entry.clone());
    let mut trimmed: Vec<String> = Vec::new();
    while entries.len() > MAX_ENTRIES {
        let old = entries.remove(0);
        trimmed.push(old.id);
    }
    write_index(&entries)?;
    // 索引更新成功后再清旧快照：即便中途失败也不会留下指向空文件的记录
    for old in trimmed {
        drop_entry(&old);
    }
    Ok(entry)
}

pub fn list() -> Vec<HistoryEntry> {
    let mut entries = read_index();
    entries.sort_by(|a, b| b.id.cmp(&a.id));
    entries
}

/// 旧版快照没有 history_id 时，按位置内容从新到旧认领时间线里对应的那条记录。
pub fn find_matching(snap: &SavedSnapshot) -> Option<String> {
    let entries = read_index();
    for entry in entries.into_iter().rev() {
        if let Ok(saved) = read_snap(&entry.id) {
            if saved.originally_auto == snap.originally_auto
                && saved.grid == snap.grid
                && saved.items == snap.items
            {
                return Some(entry.id);
            }
        }
    }
    None
}

/// 还原到某条整理之前。该条本身保留（可以再次“回到这里”，幂等），
/// 比它更晚的记录作废（时间线在此分叉）。
pub fn restore(id: &str) -> Result<usize, String> {
    let snap = read_snap(id)?;
    let restored = desktop_restore(&snap)?;
    let entries = read_index();
    let mut keep = Vec::new();
    let mut found = false;
    for e in entries {
        if e.id == id {
            found = true;
            keep.push(e);
        } else if !found {
            keep.push(e);
        } else {
            drop_entry(&e.id);
        }
    }
    if found {
        write_index(&keep)?;
    }
    Ok(restored)
}

/// 按记录 id 移除一条历史（撤销时使用，只删当前快照对应的那条，不盲删“最后一条”）。
/// 返回是否找到并移除。
pub fn remove(id: &str) -> Result<bool, String> {
    if id.is_empty() || id.contains('/') || id.contains('\\') || id.contains("..") {
        return Err("整理记录编号无效".into());
    }
    let mut entries = read_index();
    let before = entries.len();
    entries.retain(|e| e.id != id);
    if entries.len() == before {
        return Ok(false);
    }
    write_index(&entries)?;
    drop_entry(id);
    Ok(true)
}

pub fn clear() -> Result<(), String> {
    let dir = history_dir();
    if let Ok(rd) = std::fs::read_dir(&dir) {
        for f in rd.flatten() {
            let p = f.path();
            if p.is_file() {
                let _ = std::fs::remove_file(p);
            }
        }
    }
    Ok(())
}

/// 老版本只留了 snapshot.json；首次升级时把它认成一条历史，不丢用户已有的撤销能力。
pub fn migrate_legacy(snapshot_file: Option<&PathBuf>) {
    if !list().is_empty() {
        return;
    }
    let path = match snapshot_file {
        Some(p) => p,
        None => return,
    };
    let text = match std::fs::read_to_string(path) {
        Ok(t) => t,
        Err(_) => return,
    };
    let snap: SavedSnapshot = match serde_json::from_str(&text) {
        Ok(s) => s,
        Err(_) => return,
    };
    let ts = std::fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or_else(now_ms);
    let id = ts.to_string();
    if write_snap(&id, &snap).is_ok() {
        let _ = write_index(&[HistoryEntry {
            id,
            ts,
            label: format!("整理 {} 个图标（旧版记录）", snap.items.len()),
            moved: snap.items.len(),
        }]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn entry_ids_are_ordered_newest_first() {
        let a = HistoryEntry { id: "100".into(), ts: 100, label: "a".into(), moved: 1 };
        let b = HistoryEntry { id: "300".into(), ts: 300, label: "b".into(), moved: 2 };
        let mut v = vec![a, b];
        v.sort_by(|x, y| y.id.cmp(&x.id));
        assert_eq!(v[0].id, "300");
    }

    #[test]
    fn rejects_unsafe_id() {
        assert!(read_snap("../evil").is_err());
        assert!(read_snap("a/b").is_err());
    }
}
