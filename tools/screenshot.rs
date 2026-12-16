//! 屏幕截图小工具（GDI BitBlt → BMP，无第三方依赖）。
//! 编译：rustc --edition 2021 -O tools/screenshot.rs -o "$TEMP/desksort_shot.exe"
//! 用法：desksort_shot.exe out.bmp [x y w h]   （物理像素；省略则为整个虚拟桌面）

use std::ffi::c_void;
use std::io::Write;

type HDC = *mut c_void;

#[repr(C)]
struct BitmapInfoHeader {
    bi_size: u32,
    bi_width: i32,
    bi_height: i32,
    bi_planes: u16,
    bi_bit_count: u16,
    bi_compression: u32,
    bi_size_image: u32,
    bi_x_pels: i32,
    bi_y_pels: i32,
    bi_clr_used: u32,
    bi_clr_important: u32,
}

#[repr(C)]
struct BitmapInfo {
    hdr: BitmapInfoHeader,
    colors: [u32; 1],
}

#[link(name = "user32")]
extern "system" {
    fn GetDC(hwnd: *mut c_void) -> HDC;
    fn ReleaseDC(hwnd: *mut c_void, hdc: HDC) -> i32;
    fn GetSystemMetrics(index: i32) -> i32;
    fn SetProcessDpiAwarenessContext(value: isize) -> i32;
}

#[link(name = "gdi32")]
extern "system" {
    fn CreateCompatibleDC(hdc: HDC) -> HDC;
    fn CreateCompatibleBitmap(hdc: HDC, w: i32, h: i32) -> *mut c_void;
    fn SelectObject(hdc: HDC, obj: *mut c_void) -> *mut c_void;
    fn BitBlt(dst: HDC, x: i32, y: i32, w: i32, h: i32, src: HDC, sx: i32, sy: i32, rop: u32) -> i32;
    fn GetDIBits(hdc: HDC, bmp: *mut c_void, start: u32, lines: u32, bits: *mut c_void, bmi: *mut BitmapInfo, usage: u32) -> i32;
    fn DeleteObject(obj: *mut c_void) -> i32;
    fn DeleteDC(hdc: HDC) -> i32;
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() < 2 {
        eprintln!("usage: screenshot out.bmp [x y w h]");
        std::process::exit(2);
    }
    unsafe {
        SetProcessDpiAwarenessContext(-4);
        let (vx, vy, vw, vh) = (
            GetSystemMetrics(76),
            GetSystemMetrics(77),
            GetSystemMetrics(78),
            GetSystemMetrics(79),
        );
        let (x, y, w, h) = if args.len() >= 6 {
            let x: i32 = args[2].parse().unwrap();
            let y: i32 = args[3].parse().unwrap();
            let w: i32 = args[4].parse().unwrap();
            let h: i32 = args[5].parse().unwrap();
            (x, y, w, h)
        } else {
            (vx, vy, vw, vh)
        };
        let screen = GetDC(std::ptr::null_mut());
        let mem = CreateCompatibleDC(screen);
        let bmp = CreateCompatibleBitmap(screen, w, h);
        SelectObject(mem, bmp);
        let ok = BitBlt(mem, 0, 0, w, h, screen, x, y, 0x00CC_0020);
        if ok == 0 {
            eprintln!("BitBlt failed");
            std::process::exit(1);
        }
        let mut bi: BitmapInfo = std::mem::zeroed();
        bi.hdr.bi_size = std::mem::size_of::<BitmapInfoHeader>() as u32;
        bi.hdr.bi_width = w;
        bi.hdr.bi_height = -h; // top-down
        bi.hdr.bi_planes = 1;
        bi.hdr.bi_bit_count = 32;
        bi.hdr.bi_compression = 0;
        let mut buf = vec![0u8; (w * h * 4) as usize];
        let lines = GetDIBits(mem, bmp, 0, h as u32, buf.as_mut_ptr() as *mut c_void, &mut bi, 0);
        if lines != h {
            eprintln!("GetDIBits failed: {lines}");
            std::process::exit(1);
        }
        // BMP 的 alpha 通道会被当成透明度，统一置 255
        for px in buf.chunks_exact_mut(4) {
            px[3] = 255;
        }
        let file_size = 54 + buf.len();
        let mut out: Vec<u8> = Vec::with_capacity(file_size);
        out.extend_from_slice(b"BM");
        out.extend_from_slice(&(file_size as u32).to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&54u32.to_le_bytes());
        out.extend_from_slice(&40u32.to_le_bytes());
        out.extend_from_slice(&w.to_le_bytes());
        out.extend_from_slice(&(-h).to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&32u16.to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&(buf.len() as u32).to_le_bytes());
        out.extend_from_slice(&[0u8; 16]);
        out.extend_from_slice(&buf);
        let mut f = std::fs::File::create(&args[1]).expect("create output");
        f.write_all(&out).expect("write bmp");
        DeleteObject(bmp);
        DeleteDC(mem);
        ReleaseDC(std::ptr::null_mut(), screen);
        println!("saved {} ({}x{} at {},{})", args[1], w, h, x, y);
    }
}
