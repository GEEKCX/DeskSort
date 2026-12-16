//! 从系统提取真实图标（HICON → RGBA 字节），带内存缓存。

use crate::win32::*;
use std::collections::HashMap;
use std::ffi::c_void;
use std::sync::OnceLock;

#[derive(Clone)]
pub struct RgbaIcon {
    pub w: i32,
    pub h: i32,
    pub rgba: Vec<u8>,
}

fn cache() -> &'static std::sync::Mutex<HashMap<String, Option<RgbaIcon>>> {
    static CACHE: OnceLock<std::sync::Mutex<HashMap<String, Option<RgbaIcon>>>> = OnceLock::new();
    CACHE.get_or_init(|| std::sync::Mutex::new(HashMap::new()))
}

/// 把 HICON 转成自上而下的 RGBA 像素。
unsafe fn hicon_to_rgba(hicon: HICON) -> Option<RgbaIcon> {
    if hicon.is_null() {
        return None;
    }
    let mut ii: ICONINFO = zeroed();
    if GetIconInfo(hicon, &mut ii) == 0 {
        return None;
    }
    let mut out: Option<RgbaIcon> = None;
    if !ii.hbm_color.is_null() {
        let mut bmp: BITMAP = zeroed();
        let got = GetObjectW(
            ii.hbm_color as HANDLE,
            std::mem::size_of::<BITMAP>() as i32,
            &mut bmp as *mut _ as *mut c_void,
        );
        let w = bmp.bm_width;
        let h = bmp.bm_height;
        if got != 0 && w > 0 && h > 0 && w <= 256 && h <= 256 {
            let hdc = CreateCompatibleDC(std::ptr::null_mut());
            if !hdc.is_null() {
                let mut bi: BITMAPINFO = zeroed();
                bi.bmi_header.bi_size = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
                bi.bmi_header.bi_width = w;
                bi.bmi_header.bi_height = -h; // top-down
                bi.bmi_header.bi_planes = 1;
                bi.bmi_header.bi_bit_count = 32;
                bi.bmi_header.bi_compression = 0; // BI_RGB
                let px = (w * h) as usize;
                let mut buf = vec![0u8; px * 4];
                let lines = GetDIBits(
                    hdc,
                    ii.hbm_color,
                    0,
                    h as u32,
                    buf.as_mut_ptr() as *mut c_void,
                    &mut bi,
                    0,
                );
                if lines == h {
                    let has_alpha = buf.chunks_exact(4).any(|p| p[3] != 0);
                    let mut mask: Vec<u8> = Vec::new();
                    if !has_alpha && !ii.hbm_mask.is_null() {
                        let mut bi2 = bi;
                        let mut mbuf = vec![0u8; px * 4];
                        let ml = GetDIBits(
                            hdc,
                            ii.hbm_mask,
                            0,
                            h as u32,
                            mbuf.as_mut_ptr() as *mut c_void,
                            &mut bi2,
                            0,
                        );
                        if ml == h {
                            mask = mbuf;
                        }
                    }
                    let mut rgba = vec![0u8; px * 4];
                    for i in 0..px {
                        let b = buf[i * 4];
                        let g = buf[i * 4 + 1];
                        let r = buf[i * 4 + 2];
                        let a = if has_alpha {
                            buf[i * 4 + 3]
                        } else if mask.is_empty() {
                            255
                        } else if (mask[i * 4] | mask[i * 4 + 1] | mask[i * 4 + 2]) != 0 {
                            0
                        } else {
                            255
                        };
                        rgba[i * 4] = r;
                        rgba[i * 4 + 1] = g;
                        rgba[i * 4 + 2] = b;
                        rgba[i * 4 + 3] = a;
                    }
                    out = Some(RgbaIcon { w, h, rgba });
                }
                DeleteDC(hdc);
            }
        }
    }
    if !ii.hbm_mask.is_null() {
        DeleteObject(ii.hbm_mask as HANDLE);
    }
    if !ii.hbm_color.is_null() {
        DeleteObject(ii.hbm_color as HANDLE);
    }
    out
}

fn cached<F: FnOnce() -> Option<RgbaIcon>>(key: &str, build: F) -> Option<RgbaIcon> {
    if let Ok(map) = cache().lock() {
        if let Some(v) = map.get(key) {
            return v.clone();
        }
    }
    let built = build();
    if let Ok(mut map) = cache().lock() {
        map.insert(key.to_string(), built.clone());
    }
    built
}

/// 按文件/文件夹路径取系统图标（快捷方式会带上小箭头）。
pub fn icon_for_path(path: &str) -> Option<RgbaIcon> {
    let key = format!("p:{path}");
    cached(&key, || unsafe {
        let w = wide(path);
        let mut sfi: SHFILEINFOW = zeroed();
        let r = SHGetFileInfoW(
            w.as_ptr(),
            0,
            &mut sfi,
            std::mem::size_of::<SHFILEINFOW>() as u32,
            SHGFI_ICON | SHGFI_LARGEICON,
        );
        if r == 0 || sfi.h_icon.is_null() {
            return None;
        }
        let out = hicon_to_rgba(sfi.h_icon);
        DestroyIcon(sfi.h_icon);
        out
    })
}

/// 把图标编码成 PNG data URL，直接交给前端 <img>。
pub fn png_data_url(icon: &RgbaIcon) -> Option<String> {
    use base64::Engine;
    let mut buf: Vec<u8> = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut buf, icon.w as u32, icon.h as u32);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        let mut writer = enc.write_header().ok()?;
        writer.write_image_data(&icon.rgba).ok()?;
    }
    let b64 = base64::engine::general_purpose::STANDARD.encode(&buf);
    Some(format!("data:image/png;base64,{b64}"))
}

/// 系统图标（此电脑、回收站、控制面板…）的显示名 → 图标。
pub fn known_folder_icons() -> Vec<(String, RgbaIcon)> {
    let mut out = Vec::new();
    let ids = [&FOLDERID_COMPUTER, &FOLDERID_RECYCLE_BIN, &FOLDERID_CONTROL_PANEL, &FOLDERID_NETWORK];
    unsafe {
        // 这些 Shell 接口要求当前线程已初始化 COM（Tauri 命令线程不保证）
        let co = CoInitializeEx(std::ptr::null_mut(), COINIT_APARTMENTTHREADED);
        known_folder_icons_inner(&ids, &mut out);
        if co >= 0 {
            CoUninitialize();
        }
    }
    out
}

unsafe fn known_folder_icons_inner(ids: &[&GUID], out: &mut Vec<(String, RgbaIcon)>) {
    for rfid in ids {
            let mut pidl: *mut c_void = std::ptr::null_mut();
            let hr = SHGetKnownFolderIDList(*rfid, 0, std::ptr::null_mut(), &mut pidl);
            if hr != 0 || pidl.is_null() {
                continue;
            }
            let mut psz: PWSTR = std::ptr::null_mut();
            let mut name = String::new();
            if SHGetNameFromIDList(pidl, 0, &mut psz) == 0 && !psz.is_null() {
                let mut len = 0usize;
                while *psz.add(len) != 0 && len < 512 {
                    len += 1;
                }
                name = String::from_utf16_lossy(std::slice::from_raw_parts(psz, len));
                CoTaskMemFree(psz as *mut c_void);
            }
            if !name.is_empty() {
                let icon = cached(&format!("k:{name}"), || {
                    let mut sfi: SHFILEINFOW = zeroed();
                    let r = SHGetFileInfoW(
                        pidl as PCWSTR,
                        0,
                        &mut sfi,
                        std::mem::size_of::<SHFILEINFOW>() as u32,
                        SHGFI_PIDL | SHGFI_ICON | SHGFI_LARGEICON,
                    );
                    if r == 0 || sfi.h_icon.is_null() {
                        return None;
                    }
                    let out = hicon_to_rgba(sfi.h_icon);
                    DestroyIcon(sfi.h_icon);
                    out
                });
                if let Some(icon) = icon {
                    out.push((name.clone(), icon));
                    // 桌面上的“控制面板”与系统文件夹里显示的“所有控制面板项”是同一个东西
                    if name.contains("控制面板项") {
                        out.push(("控制面板".to_string(), out[out.len() - 1].1.clone()));
                    }
                }
            }
            CoTaskMemFree(pidl);
        }
}
