//! 桌序用到的 Win32 接口声明（x64，直接 FFI，无额外依赖）。
#![allow(non_snake_case, non_camel_case_types, dead_code, clippy::missing_safety_doc)]

use std::ffi::c_void;

pub type HWND = *mut c_void;
pub type HANDLE = *mut c_void;
pub type HKEY = *mut c_void;
pub type HICON = *mut c_void;
pub type HBITMAP = *mut c_void;
pub type HDC = *mut c_void;
pub type BOOL = i32;
pub type HRESULT = i32;
pub type LPARAM = isize;
pub type WPARAM = usize;
pub type LRESULT = isize;
pub type PCWSTR = *const u16;
pub type PWSTR = *mut u16;

#[repr(C)]
#[derive(Clone, Copy)]
pub struct GUID {
    pub data1: u32,
    pub data2: u16,
    pub data3: u16,
    pub data4: [u8; 8],
}

pub const fn guid(a: u32, b: u16, c: u16, d: [u8; 8]) -> GUID {
    GUID { data1: a, data2: b, data3: c, data4: d }
}

pub const CLSID_SHELL_LINK: GUID = guid(0x00021401, 0, 0, [0xC0, 0, 0, 0, 0, 0, 0, 0x46]);
pub const IID_ISHELL_LINK_W: GUID = guid(0x000214F9, 0, 0, [0xC0, 0, 0, 0, 0, 0, 0, 0x46]);
pub const IID_IPERSIST_FILE: GUID = guid(0x0000010B, 0, 0, [0xC0, 0, 0, 0, 0, 0, 0, 0x46]);

pub const FOLDERID_DESKTOP: GUID = guid(0xB4BFCC3A, 0xDB2C, 0x424C, [0xB0, 0x29, 0x7F, 0xE9, 0x9A, 0x87, 0xC6, 0x41]);
pub const FOLDERID_PUBLIC_DESKTOP: GUID = guid(0xC4AA340D, 0xF20F, 0x4863, [0xAF, 0xEF, 0xF8, 0x7E, 0xF2, 0xE6, 0xBA, 0x25]);
pub const FOLDERID_COMPUTER: GUID = guid(0x0AC0837C, 0xBBF8, 0x452A, [0x85, 0x0D, 0x79, 0xD0, 0x8E, 0x66, 0x7C, 0xA7]);
pub const FOLDERID_RECYCLE_BIN: GUID = guid(0xB7534046, 0x3ECB, 0x4C18, [0xBE, 0x4E, 0x64, 0xCD, 0x4C, 0xB7, 0xD6, 0xAC]);
pub const FOLDERID_CONTROL_PANEL: GUID = guid(0x82A74AEB, 0xAEB4, 0x465C, [0xA0, 0x14, 0xD0, 0x97, 0xEE, 0x34, 0x6D, 0x63]);
pub const FOLDERID_NETWORK: GUID = guid(0xD20BEEC4, 0x5CA8, 0x4905, [0xAE, 0x3B, 0xBB, 0xFD, 0x3E, 0xA9, 0xDF, 0xA5]);

#[repr(C)]
#[derive(Clone, Copy, Default)]
pub struct POINT {
    pub x: i32,
    pub y: i32,
}

#[repr(C)]
#[derive(Clone, Copy, Default)]
pub struct RECT {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

#[repr(C)]
pub struct LVITEMW {
    pub mask: u32,
    pub i_item: i32,
    pub i_sub_item: i32,
    pub state: u32,
    pub state_mask: u32,
    pub psz_text: *mut u16,
    pub cch_text_max: i32,
    pub i_image: i32,
    pub l_param: isize,
    pub i_indent: i32,
    pub i_group_id: i32,
    pub c_columns: u32,
    pub pu_columns: *mut u32,
    pub pi_col_fmt: *mut i32,
    pub i_group: i32,
}

#[repr(C)]
pub struct SHFILEINFOW {
    pub h_icon: HICON,
    pub i_icon: i32,
    pub dw_attributes: u32,
    pub sz_display_name: [u16; 260],
    pub sz_type_name: [u16; 80],
}

#[repr(C)]
pub struct ICONINFO {
    pub f_icon: BOOL,
    pub x_hotspot: u32,
    pub y_hotspot: u32,
    pub hbm_mask: HBITMAP,
    pub hbm_color: HBITMAP,
}

#[repr(C)]
pub struct BITMAP {
    pub bm_type: i32,
    pub bm_width: i32,
    pub bm_height: i32,
    pub bm_width_bytes: i32,
    pub bm_planes: u16,
    pub bm_bits_pixel: u16,
    pub bm_bits: *mut c_void,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct BITMAPINFOHEADER {
    pub bi_size: u32,
    pub bi_width: i32,
    pub bi_height: i32,
    pub bi_planes: u16,
    pub bi_bit_count: u16,
    pub bi_compression: u32,
    pub bi_size_image: u32,
    pub bi_x_pels_per_meter: i32,
    pub bi_y_pels_per_meter: i32,
    pub bi_clr_used: u32,
    pub bi_clr_important: u32,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct BITMAPINFO {
    pub bmi_header: BITMAPINFOHEADER,
    pub bmi_colors: [u32; 1],
}

#[repr(C)]
struct IShellLinkWVtbl {
    query_interface: unsafe extern "system" fn(*mut c_void, *const GUID, *mut *mut c_void) -> HRESULT,
    add_ref: unsafe extern "system" fn(*mut c_void) -> u32,
    release: unsafe extern "system" fn(*mut c_void) -> u32,
    get_path: unsafe extern "system" fn(*mut c_void, *mut u16, i32, *mut c_void, u32) -> HRESULT,
    get_id_list: unsafe extern "system" fn(*mut c_void, *mut *mut c_void) -> HRESULT,
}

#[repr(C)]
struct IPersistFileVtbl {
    query_interface: unsafe extern "system" fn(*mut c_void, *const GUID, *mut *mut c_void) -> HRESULT,
    add_ref: unsafe extern "system" fn(*mut c_void) -> u32,
    release: unsafe extern "system" fn(*mut c_void) -> u32,
    get_class_id: unsafe extern "system" fn(*mut c_void, *mut GUID) -> HRESULT,
    is_dirty: unsafe extern "system" fn(*mut c_void) -> HRESULT,
    load: unsafe extern "system" fn(*mut c_void, PCWSTR, u32) -> HRESULT,
}

// ── 常量 ──────────────────────────────────────────────────────────────
pub const LVM_GETITEMCOUNT: u32 = 0x1004;
pub const LVM_SETITEMPOSITION: u32 = 0x100F;
pub const LVM_GETITEMPOSITION: u32 = 0x1010;
pub const LVM_GETITEMSPACING: u32 = 0x1033;
pub const LVM_GETITEMW: u32 = 0x104B;
pub const LVIF_TEXT: u32 = 0x0001;
pub const LVIF_IMAGE: u32 = 0x0002;
pub const GWL_STYLE: i32 = -16;
pub const LVS_AUTOARRANGE: isize = 0x0100;
pub const SPI_GETWORKAREA: u32 = 0x0030;
pub const SMTO_ABORTIFHUNG: u32 = 0x0002;
pub const SHGFI_ICON: u32 = 0x0100;
pub const SHGFI_LARGEICON: u32 = 0x0000;
pub const SHGFI_PIDL: u32 = 0x0008;
pub const COINIT_APARTMENTTHREADED: u32 = 0x2;
pub const CLSCTX_INPROC_SERVER: u32 = 0x1;

pub const PROCESS_VM_OPERATION: u32 = 0x0008;
pub const PROCESS_VM_READ: u32 = 0x0010;
pub const PROCESS_VM_WRITE: u32 = 0x0020;
pub const PROCESS_QUERY_INFORMATION: u32 = 0x0400;
pub const MEM_COMMIT: u32 = 0x1000;
pub const MEM_RESERVE: u32 = 0x2000;
pub const MEM_RELEASE: u32 = 0x8000;
pub const PAGE_READWRITE: u32 = 0x04;
pub const MOVEFILE_REPLACE_EXISTING: u32 = 0x00000001;
pub const MOVEFILE_WRITE_THROUGH: u32 = 0x00000008;

pub const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
pub const DWMWA_BORDER_COLOR: u32 = 34;
pub const DWMWCP_ROUND: i32 = 2;

#[link(name = "user32")]
extern "system" {
    pub fn FindWindowW(lp_class_name: PCWSTR, lp_window_name: PCWSTR) -> HWND;
    pub fn FindWindowExW(hwnd_parent: HWND, hwnd_child_after: HWND, lpsz_class: PCWSTR, lpsz_window: PCWSTR) -> HWND;
    pub fn EnumWindows(lp_enum_func: Option<unsafe extern "system" fn(HWND, LPARAM) -> BOOL>, l_param: LPARAM) -> BOOL;
    pub fn GetClassNameW(hwnd: HWND, lp_class_name: PWSTR, n_max_count: i32) -> i32;
    pub fn GetWindowThreadProcessId(hwnd: HWND, lpdw_process_id: *mut u32) -> u32;
    pub fn SendMessageTimeoutW(
        hwnd: HWND,
        msg: u32,
        w_param: WPARAM,
        l_param: LPARAM,
        fu_flags: u32,
        u_timeout: u32,
        lpdw_result: *mut usize,
    ) -> LRESULT;
    pub fn GetWindowLongPtrW(hwnd: HWND, n_index: i32) -> isize;
    pub fn SetWindowLongPtrW(hwnd: HWND, n_index: i32, dw_new_long: isize) -> isize;
    pub fn SystemParametersInfoW(ui_action: u32, ui_param: u32, pv_param: *mut c_void, f_win_ini: u32) -> BOOL;
    pub fn ClientToScreen(hwnd: HWND, lp_point: *mut POINT) -> BOOL;
    pub fn GetDC(hwnd: HWND) -> HDC;
    pub fn ReleaseDC(hwnd: HWND, hdc: HDC) -> i32;
    pub fn DestroyIcon(h_icon: HICON) -> BOOL;
    pub fn GetIconInfo(h_icon: HICON, piconinfo: *mut ICONINFO) -> BOOL;
    pub fn IsWindow(hwnd: HWND) -> BOOL;
}

#[link(name = "gdi32")]
extern "system" {
    pub fn GetObjectW(h: HANDLE, c: i32, pv: *mut c_void) -> i32;
    pub fn GetDIBits(
        hdc: HDC,
        hbm: HBITMAP,
        start: u32,
        c_lines: u32,
        lpv_bits: *mut c_void,
        lpbmi: *mut BITMAPINFO,
        usage: u32,
    ) -> i32;
    pub fn DeleteObject(ho: HANDLE) -> BOOL;
    pub fn CreateCompatibleDC(hdc: HDC) -> HDC;
    pub fn DeleteDC(hdc: HDC) -> BOOL;
}

#[link(name = "kernel32")]
extern "system" {
    pub fn OpenProcess(dw_desired_access: u32, b_inherit_handle: BOOL, dw_process_id: u32) -> HANDLE;
    pub fn CloseHandle(h_object: HANDLE) -> BOOL;
    pub fn VirtualAllocEx(
        h_process: HANDLE,
        lp_address: *mut c_void,
        dw_size: usize,
        fl_allocation_type: u32,
        fl_protect: u32,
    ) -> *mut c_void;
    pub fn VirtualFreeEx(h_process: HANDLE, lp_address: *mut c_void, dw_size: usize, dw_free_type: u32) -> BOOL;
    pub fn WriteProcessMemory(
        h_process: HANDLE,
        lp_base_address: *mut c_void,
        lp_buffer: *const c_void,
        n_size: usize,
        lp_number_of_bytes_written: *mut usize,
    ) -> BOOL;
    pub fn ReadProcessMemory(
        h_process: HANDLE,
        lp_base_address: *const c_void,
        lp_buffer: *mut c_void,
        n_size: usize,
        lp_number_of_bytes_read: *mut usize,
    ) -> BOOL;
    pub fn MoveFileExW(lp_existing_file_name: PCWSTR, lp_new_file_name: PCWSTR, dw_flags: u32) -> BOOL;
}

#[link(name = "shell32")]
extern "system" {
    pub fn SHGetFileInfoW(
        psz_path: PCWSTR,
        dw_file_attributes: u32,
        psfi: *mut SHFILEINFOW,
        cb_file_info: u32,
        u_flags: u32,
    ) -> usize;
    pub fn SHGetKnownFolderIDList(rfid: *const GUID, dw_flags: u32, h_token: HANDLE, ppidl: *mut *mut c_void) -> HRESULT;
    pub fn SHGetKnownFolderPath(rfid: *const GUID, dw_flags: u32, h_token: HANDLE, ppsz_path: *mut PWSTR) -> HRESULT;
    pub fn SHGetNameFromIDList(pidl: *const c_void, sigdn_name: i32, ppsz_name: *mut PWSTR) -> HRESULT;
}

#[link(name = "ole32")]
extern "system" {
    pub fn CoInitializeEx(pv_reserved: *mut c_void, dw_co_init: u32) -> HRESULT;
    pub fn CoUninitialize();
    pub fn CoCreateInstance(
        rclsid: *const GUID,
        p_unk_outer: *mut c_void,
        dw_cls_context: u32,
        riid: *const GUID,
        ppv: *mut *mut c_void,
    ) -> HRESULT;
    pub fn CoTaskMemFree(pv: *mut c_void);
}

#[link(name = "dwmapi")]
extern "system" {
    pub fn DwmSetWindowAttribute(hwnd: HWND, dw_attribute: u32, pv_attribute: *const c_void, cb_attribute: u32) -> HRESULT;
}

#[link(name = "advapi32")]
extern "system" {
    pub fn RegGetValueW(
        hkey: HKEY,
        lp_sub_key: PCWSTR,
        lp_value: PCWSTR,
        dw_flags: u32,
        pdw_type: *mut u32,
        pv_data: *mut c_void,
        pcb_data: *mut u32,
    ) -> i32;
}

/// 把字符串转成以 0 结尾的 UTF-16 缓冲。
pub fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

/// 原子替换文件：直接覆盖目标（不先删除），并等写入落到磁盘。
/// 杀毒软件 / 搜索索引短暂占用目标时重试几次，仍失败再如实返回系统错误。
pub fn move_file_replace(src: &std::path::Path, dst: &std::path::Path) -> std::io::Result<()> {
    let s = wide(&src.to_string_lossy());
    let d = wide(&dst.to_string_lossy());
    let mut last = None;
    for attempt in 0..4u64 {
        let ok = unsafe {
            MoveFileExW(
                s.as_ptr(),
                d.as_ptr(),
                MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
            )
        };
        if ok != 0 {
            return Ok(());
        }
        let err = std::io::Error::last_os_error();
        let code = err.raw_os_error().unwrap_or(0);
        // ERROR_ACCESS_DENIED(5) / ERROR_SHARING_VIOLATION(32)：值得等一会儿再试
        if attempt < 3 && (code == 5 || code == 32) {
            std::thread::sleep(std::time::Duration::from_millis(25 * (attempt + 1)));
            last = Some(err);
            continue;
        }
        return Err(err);
    }
    Err(last.unwrap_or_else(|| std::io::Error::new(std::io::ErrorKind::Other, "替换文件失败")))
}

pub fn zeroed<T>() -> T {
    unsafe { std::mem::zeroed() }
}

/// 解析 .lnk 快捷方式的目标。
pub enum LinkTarget {
    Folder,
    App,
    File(String),
    Namespace,
    Unknown,
}

fn is_app_ext(ext: &str) -> bool {
    matches!(ext, ".exe" | ".com" | ".bat" | ".cmd" | ".scr" | ".msc" | ".cpl" | ".url")
}

pub fn resolve_lnk(path: &std::path::Path) -> LinkTarget {
    unsafe {
        let co = CoInitializeEx(std::ptr::null_mut(), COINIT_APARTMENTTHREADED);
        let mut result = LinkTarget::Unknown;
        let mut link: *mut c_void = std::ptr::null_mut();
        let hr = CoCreateInstance(
            &CLSID_SHELL_LINK,
            std::ptr::null_mut(),
            CLSCTX_INPROC_SERVER,
            &IID_ISHELL_LINK_W,
            &mut link,
        );
        if hr == 0 && !link.is_null() {
            let vtbl = *(link as *const *const IShellLinkWVtbl);
            let mut pf: *mut c_void = std::ptr::null_mut();
            if ((*vtbl).query_interface)(link, &IID_IPERSIST_FILE, &mut pf) == 0 && !pf.is_null() {
                let pvt = *(pf as *const *const IPersistFileVtbl);
                let wpath = wide(&path.to_string_lossy());
                if ((*pvt).load)(pf, wpath.as_ptr(), 0) == 0 {
                    let mut buf = [0u16; 1024];
                    let mut idlist: *mut c_void = std::ptr::null_mut();
                    let has_idlist = ((*vtbl).get_id_list)(link, &mut idlist) == 0 && !idlist.is_null();
                    if has_idlist {
                        CoTaskMemFree(idlist);
                    }
                    let hrp = ((*vtbl).get_path)(link, buf.as_mut_ptr(), buf.len() as i32, std::ptr::null_mut(), 0);
                    let len = buf.iter().position(|&c| c == 0).unwrap_or(0);
                    let target = String::from_utf16_lossy(&buf[..len]);
                    if hrp == 0 && !target.is_empty() {
                        let tp = std::path::Path::new(&target);
                        let ext = tp
                            .extension()
                            .map(|e| format!(".{}", e.to_string_lossy().to_lowercase()))
                            .unwrap_or_default();
                        match std::fs::metadata(tp) {
                            Ok(md) if md.is_dir() => result = LinkTarget::Folder,
                            Ok(_) => {
                                result = if is_app_ext(&ext) { LinkTarget::App } else { LinkTarget::File(ext) }
                            }
                            Err(_) => {
                                result = if is_app_ext(&ext) {
                                    LinkTarget::App
                                } else if !ext.is_empty() {
                                    LinkTarget::File(ext)
                                } else if has_idlist {
                                    LinkTarget::Namespace
                                } else {
                                    LinkTarget::App
                                };
                            }
                        }
                    } else if has_idlist {
                        result = LinkTarget::Namespace;
                    }
                }
                ((*pvt).release)(pf);
            }
            ((*vtbl).release)(link);
        }
        if co >= 0 {
            CoUninitialize();
        }
        result
    }
}

/// 读取已知文件夹的本地化显示名（用于识别桌面系统图标）。
pub fn known_folder_display_name(rfid: &GUID) -> Option<String> {
    unsafe {
        let mut pidl: *mut c_void = std::ptr::null_mut();
        let co = CoInitializeEx(std::ptr::null_mut(), COINIT_APARTMENTTHREADED);
        let hr = SHGetKnownFolderIDList(rfid, 0, std::ptr::null_mut(), &mut pidl);
        let mut name: Option<String> = None;
        if hr == 0 && !pidl.is_null() {
            let mut psz: PWSTR = std::ptr::null_mut();
            if SHGetNameFromIDList(pidl, 0, &mut psz) == 0 && !psz.is_null() {
                let mut len = 0usize;
                while *psz.add(len) != 0 && len < 512 {
                    len += 1;
                }
                name = Some(String::from_utf16_lossy(std::slice::from_raw_parts(psz, len)));
                CoTaskMemFree(psz as *mut c_void);
            }
            CoTaskMemFree(pidl);
        }
        if co >= 0 {
            CoUninitialize();
        }
        name
    }
}

/// 读取已知文件夹路径。
pub fn known_folder_path(rfid: &GUID) -> Option<std::path::PathBuf> {
    unsafe {
        let mut psz: PWSTR = std::ptr::null_mut();
        if SHGetKnownFolderPath(rfid, 0, std::ptr::null_mut(), &mut psz) != 0 || psz.is_null() {
            return None;
        }
        let mut len = 0usize;
        while *psz.add(len) != 0 && len < 1024 {
            len += 1;
        }
        let s = String::from_utf16_lossy(std::slice::from_raw_parts(psz, len));
        CoTaskMemFree(psz as *mut c_void);
        Some(std::path::PathBuf::from(s))
    }
}

/// 当前主屏工作区，以及桌面图标列表控件客户区原点在屏幕上的位置。
pub fn work_area_and_origin(lv: HWND) -> (RECT, POINT) {
    unsafe {
        let mut work = RECT::default();
        SystemParametersInfoW(SPI_GETWORKAREA, 0, &mut work as *mut _ as *mut c_void, 0);
        let mut origin = POINT::default();
        ClientToScreen(lv, &mut origin);
        (work, origin)
    }
}

/// 把窗口圆角和描边换成当前主题的配色（border_rgb 为 [R, G, B]）。
pub fn dress_window(hwnd: HWND, border_rgb: [u8; 3]) {
    unsafe {
        let pref = DWMWCP_ROUND;
        DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            &pref as *const i32 as *const c_void,
            std::mem::size_of::<i32>() as u32,
        );
        // COLORREF 是 0x00BBGGRR
        let border: u32 =
            ((border_rgb[2] as u32) << 16) | ((border_rgb[1] as u32) << 8) | border_rgb[0] as u32;
        DwmSetWindowAttribute(hwnd, DWMWA_BORDER_COLOR, &border as *const u32 as *const c_void, 4);
    }
}

/// Windows「应用使用浅色模式」偏好：AppsUseLightTheme == 0 表示深色。
/// 读不到（旧系统 / 注册表受限）时按浅色处理。
pub fn system_prefers_dark() -> bool {
    const HKEY_CURRENT_USER: usize = 0x8000_0001;
    const RRF_RT_REG_DWORD: u32 = 0x0000_0010;
    unsafe {
        let sub = wide(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
        let val = wide("AppsUseLightTheme");
        let mut data: u32 = 1;
        let mut size = std::mem::size_of::<u32>() as u32;
        let hr = RegGetValueW(
            HKEY_CURRENT_USER as HKEY,
            sub.as_ptr(),
            val.as_ptr(),
            RRF_RT_REG_DWORD,
            std::ptr::null_mut(),
            &mut data as *mut u32 as *mut c_void,
            &mut size,
        );
        hr == 0 && data == 0
    }
}
