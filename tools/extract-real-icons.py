# R3 真实图标走查：从 Windows 系统图标库抽取真实图标，导出 PNG 供无头浏览器注入 mock。
# 只用于走查截图，不参与运行时打包。
import ctypes, os, sys
from ctypes import wintypes
from PIL import Image

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out', 'realicons')
os.makedirs(out, exist_ok=True)
u = ctypes.WinDLL('user32', use_last_error=True)
k = ctypes.WinDLL('kernel32', use_last_error=True)
sh = ctypes.WinDLL('shell32', use_last_error=True)
g = ctypes.WinDLL('gdi32', use_last_error=True)

# ExtractIconExW 由 shell32.dll 导出，可以取出系统 DLL 里的真实图标句柄
sh.ExtractIconExW.argtypes = [wintypes.LPCWSTR, ctypes.c_int, ctypes.POINTER(wintypes.HICON), ctypes.POINTER(wintypes.HICON), wintypes.UINT]
u.DestroyIcon.argtypes = [wintypes.HICON]

SOURCES = [
    (r'C:\Windows\System32\shell32.dll', [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48], 'shell'),
    (r'C:\Windows\System32\imageres.dll', [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40], 'res'),
]

# Pillow 可从 HICON 读像素：借助 GetIconInfo + GetDIBits 走 GDI
class BITMAPINFOHEADER(ctypes.Structure):
    _fields_ = [('biSize', wintypes.DWORD), ('biWidth', wintypes.LONG), ('biHeight', wintypes.LONG),
                ('biPlanes', wintypes.WORD), ('biBitCount', wintypes.WORD), ('biCompression', wintypes.DWORD),
                ('biSizeImage', wintypes.DWORD), ('biXPelsPerMeter', wintypes.LONG), ('biYPelsPerMeter', wintypes.LONG),
                ('biClrUsed', wintypes.DWORD), ('biClrImportant', wintypes.DWORD)]

class ICONINFO(ctypes.Structure):
    _fields_ = [('fIcon', wintypes.BOOL), ('xHotspot', wintypes.DWORD), ('yHotspot', wintypes.DWORD),
                ('hbmMask', wintypes.HBITMAP), ('hbmColor', wintypes.HBITMAP)]

u.GetIconInfo.argtypes = [wintypes.HICON, ctypes.POINTER(ICONINFO)]
u.GetDC.restype = wintypes.HDC
g.GetDIBits.argtypes = [wintypes.HDC, wintypes.HBITMAP, wintypes.UINT, wintypes.UINT, ctypes.c_void_p, ctypes.POINTER(BITMAPINFOHEADER), wintypes.UINT]
g.DeleteObject.argtypes = [wintypes.HGDIOBJ]
u.DestroyIcon.argtypes = [wintypes.HICON]

def hicon_to_png(hicon):
    info = ICONINFO()
    if not u.GetIconInfo(hicon, ctypes.byref(info)):
        return None
    try:
        hdc = u.GetDC(0)
        bi = BITMAPINFOHEADER()
        bi.biSize = ctypes.sizeof(BITMAPINFOHEADER)
        g.GetDIBits(hdc, info.hbmColor, 0, 0, None, ctypes.byref(bi), 0)
        w, h = bi.biWidth, abs(bi.biHeight)
        if w <= 0 or h <= 0 or w > 512 or h > 512:
            return None
        bi.biBitCount = 32
        bi.biCompression = 0
        buf = (ctypes.c_ubyte * (w * h * 4))()
        got = g.GetDIBits(hdc, info.hbmColor, 0, h, buf, ctypes.byref(bi), 0)
        if not got:
            return None
        # DIB 为自下而上 BGRA；转 RGB 并上下翻转
        img = Image.frombuffer('RGBA', (w, h), bytes(buf), 'raw', 'BGRA', 0, 1).transpose(Image.Transpose.FLIP_TOP_BOTTOM)
        return img
    finally:
        if info.hbmColor: g.DeleteObject(info.hbmColor)
        if info.hbmMask: g.DeleteObject(info.hbmMask)

saved = []
for path, indices, tag in SOURCES:
    if not os.path.exists(path):
        continue
    for idx in indices:
        big = wintypes.HICON()
        small = wintypes.HICON()
        n = sh.ExtractIconExW(path, idx, ctypes.byref(big), ctypes.byref(small), 1)
        hicon = big if big else (small if n > 1 else None)
        if not hicon:
            continue
        img = hicon_to_png(hicon)
        if img:
            name = f'{tag}_{idx:03d}.png'
            img.save(os.path.join(out, name))
            saved.append(name)
        u.DestroyIcon(big)
        if small: u.DestroyIcon(small)

print(f'extracted {len(saved)} real icons -> {out}')
print(' '.join(saved[:12]))
