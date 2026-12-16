<div align="center">

# 桌序 · DeskSort

**按你的规矩，把 Windows 桌面排整齐。**

一款只在本机运行的 Windows 桌面图标整理器：先定规则，再看预览，一键落位，随时撤销。

![界面预览](docs/screenshots/main.png)

</div>

## 它能做什么

- **规则排序**：把桌面图标按类型分成「系统图标 / 文件夹 / 软件快捷方式 / 文档 / 图片与音频 / 压缩包与安装包 / 其他」等规则，左侧列表从上往下依次匹配，拖动手柄即可改先后。
- **组内细分排序**：每条规则内部还能按格式/形态再分段，例如「文件夹」里默认 *快捷方式 → 实体文件夹*，「文档」里默认 *PDF → DOCX → 快捷方式*；每段内部再按名称或修改时间排，细分顺序可上下调整，也可一键关闭。
- **三套场景**：「默认 / 工作 / 素材」各自记住一套规则顺序，点一下即切换，预览实时跟着变。
- **自然竖向流**：所有图标首尾相接成一块连续的矩形，先竖后横，填满一列再换下一列，同 Windows 桌面的排布习惯一致；规则先后体现为整块内部的顺序与很浅的分组色带/标签。
- **按真实像素预览**：右侧预览按主屏工作区的真实像素等比缩小绘制，图标落位与最终桌面一致；「整理前 / 整理后」可对照，「紧凑 / 留白」控制规则之间是否空出一格，「分组框」开关可隐藏色带与标签。
- **一键整理 / 一键撤销**：点「就按这样整理」即按预览落位；整理前自动保存快照到 `%APPDATA%\DeskSort\snapshot.json` 并暂时关闭桌面「自动排列」，即使关掉软件再打开，仍可点「撤销整理」还原全部图标并恢复自动排列。
- **自动适应缩放与分辨率**：桌面图标放大缩小、显示缩放或分辨率变化、增删图标后，预览会自动按新网格刷新（无需手动重扫）；整理前会再次核对网格，目标位置超出屏幕会被拒绝；网格放不下全部图标时给出提示并禁用整理。缩放后再撤销，会按「第几列第几行」把图标映射回新网格，不会跑出屏幕。
- **关于页**：标题栏「关于」可查看软件名、制作者、版本、简介与使用说明。

![关于页](docs/screenshots/about.png)

## 下载与安装

前往 [Releases](https://github.com/yuanshipoem/DeskSort/releases) 下载：

- **`DeskSort_0.1.3_x64-setup.exe`**：NSIS 安装包（推荐），按向导安装即可。
- **`DeskSort_0.1.3_x64-portable.exe`**：绿色免安装单文件，双击即用。

系统要求：Windows 10 1809 及以上 / Windows 11（x64），WebView2 运行时（Windows 11 已自带；Windows 10 如缺失，安装包会自动安装）。

安装包已中文化（简体中文 / English 双语，按系统语言自动选择，不弹语言选择框）。检测到已安装旧版时会提供「直接升级（保留排序规则与数据）/ 卸载后重装」选项；升级安装不会被清除排序规则、设置与快照，装完默认直接启动桌序。

## 使用说明

1. 启动后软件会读取当前桌面图标并在右侧画出预览，左侧是规则清单。
2. 拖动每条规则左侧的手柄改顺序；点开一条规则，可改组内排法（按名称 / 按修改时间）与细分顺序。
3. 顶部切换场景（默认 / 工作 / 素材），右下角调整「分组框」「紧凑 / 留白」，确认预览满意。
4. 点右下角 **「就按这样整理」**，桌面图标随即按预览落位，预览右上角盖上「已整理」。
5. 想还原，点左下角 **「撤销整理」**。
6. 鼠标停在左侧规则、预览中的色带或标签上，会高亮这条规则对应的图标。

> 带图钉固定的图标不参与整理；没命中任何规则的图标自动落进「其他」。整理仅作用于主显示器上的图标。

## 从源码构建

需要 Rust（1.77+）、Node.js（可选，仅用于运行界面检查脚本）。

```bash
# 1. 编译 release 可执行文件（内嵌前端页面）
cd src-tauri
cargo build --release --features custom-protocol

# 2. 生成 NSIS 安装包（需要 Tauri CLI 2）
cargo install tauri-cli --version "^2"
cargo tauri build
```

- 不安装 Tauri CLI 也可以直接运行 `src-tauri/target/release/desksort.exe` 或 `dist/桌序.exe`。
- 想在浏览器里直接看界面：打开 `app/index.html`，此时由 `app/mock.js` 中的演示数据驱动交互（不含任何真实桌面信息）。

### 命令行自检（开发用）

```bash
desksort.exe --dump-scan       # 以 JSON 打印当前桌面扫描结果
desksort.exe --self-test       # 移动若干图标、核对后复位
desksort.exe --self-test-flow  # 整理 → 快照落盘 → 模拟重启 → 撤销 → 校验零差异
```

`tools/` 下另有执行层探针（`probe.rs`）、无头浏览器界面回归（`uitest.mjs`、`subtest.mjs`、`abouttest.mjs`、`scaletest.mjs`、`measure.mjs`、`zoom.mjs`）等开发辅助脚本。

## 项目结构

```
app/                    前端（纯 HTML/CSS/JS，无构建步骤）
  index.html            界面与样式
  app.js                规则、布局、渲染与交互
  mock.js               演示数据，用于浏览器预览
src-tauri/              Tauri 2 + Rust 后端
  src/win32.rs          Win32 FFI 与窗口外观
  src/icons.rs          系统/文件图标提取并编码为 PNG data URL
  src/desktop.rs        桌面列表视图读写、扫描、分类、整理与撤销快照
  src/lib.rs            Tauri 命令（scan_desktop / apply_layout / undo_layout）与核心逻辑
  src/main.rs           入口、DPI 感知与命令行自检
  tauri.conf.json       窗口与打包配置（NSIS）
tools/                  开发辅助：探针、截图、界面测试
docs/screenshots/       README 截图
桌序-UI方案.html        早期 UI 设计稿
```

## 实现要点

- 不走 `SendKeys`/模拟鼠标，直接通过 Win32 消息跨进程操作桌面的 `SysListView32`：`LVM_GETITEMCOUNT`、`LVM_GETITEMW`、`LVM_GETITEMPOSITION`、`LVM_SETITEMPOSITION`、`LVM_GETITEMSPACING` 等，读写坐标即时生效。
- 启动最早处设置 `SetProcessDpiAwarenessContext(-4)`（Per-Monitor V2），坐标与网格在 150% 缩放下同样准确。
- 整理时若桌面开着「自动排列」（`LVS_AUTOARRANGE`），先临时关闭再落位；网格原点会随之漂移，扫描时按现有图标位置取众数反推。
- 落位期间会临时关闭「对齐到网格」（`LVS_EX_SNAPTOGRID`）：否则目标格仍被别的图标占着时，Windows 会把写入的图标吸附到相邻空格，导致「没摆到预期位置」和桌面空洞；精确落位后再恢复原设置。整理完成后预览直接采用重新扫描的真实坐标，所见即所得。
- `.lnk` 通过 `IShellLinkW` + `IPersistFile` 解析真实目标再分类；图标由 `SHGetFileInfoW` / 已知文件夹 ID 列表提取，经 `GetDIBits` 转 RGBA 后用 `png` 编码。
- 前端布局：序列第 *i* 项落在第 `floor(i / rows)` 列、`i % rows` 行，与真实桌面网格一一对应；网格容量只统计完整落在工作区内的格子（`cols = floor((work.w - ox) / cw)`），并以 `cols × rows` 为硬上限，放不下时先收回留白、再提示溢出，绝不把图标排到屏幕外。
- 桌面变化感知：前端轮询轻量命令 `desk_metrics`（只读数量、间距、工作区与网格，不读名称和图标），签名变化即自动重扫重排；整理前还会再核对一次。
- 撤销快照记录拍摄时的网格；若桌面缩放 / 改分辨率后再撤销，按列行索引映射到当前网格并夹在工作区内。

## 致谢与许可

- 制作者：**tony·黄**
- 版本：v0.1.3
- 许可：[MIT](LICENSE)
