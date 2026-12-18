# 桌序 DeskSort v0.2.0 · 严格 UI 审计与下一步修改意见

- 日期：2026-12-18
- 对象：工作区当前版本（v0.2.0 已发布内容 + 原生窗口主题、两步确认、版本号读取、文档清理这四项未提交改动）
- 口径：对标一线桌面工具（Windows Fluent 规范 + WCAG 2.2 AA + Nielsen 可用性十条 + 成熟设计系统的一致性要求），只看「实际渲染结果与可操作路径」，不按代码意图打分。
- 方法：
  - 源码走查：`app/index.html`、`app/theme.css`、`app/theme.js`、`app/app.js`、`app/mock.js`、`src-tauri/tauri.conf.json`、`src-tauri/src/lib.rs`、`src-tauri/src/win32.rs`
  - 无头 Chrome（Chromium，与 WebView2 同源）实测：1480×930 / 1366×768 / 1280×720 / 1180×720 / 1120×720 / 1024×720 / 911×512 / 760×600 八档视口；默认、展开规则、自建规则弹层、主题菜单、关于（简介 / 使用说明）、已整理、放大、整理前、清空/还原确认、空桌面、网格溢出等状态
  - 真实鼠标 / 键盘事件（`Input.dispatchMouseEvent` / `Input.dispatchKeyEvent`）验证焦点与键盘路径
  - 复用既有对比度审计（3 主题 × 6 状态 × 1629 个文本节点）与三主题走查截图
- 复现：`node tools/audit-shots.mjs`，输出在 `tools/out/audit/`（`01_default_1480.png` … `16_overflow.png`、`metrics_default.json`、`tab_order.json`、`probe_*.png`）

## 一、总评

设计气质（纸面、朱砂、宋体标题的东方编辑感）与 R1–R4 的打磨是扎实的，三套主题的 token 体系也已经稳定。当前短板集中在**窗口适配（高 DPI / 小屏）**、**不可用状态的反馈**与**键盘 / 弹层细节**——这三类恰好是「看静态图看不出来、但用户每天会撞上」的部分。

| 维度 | 评分 | 结论 |
| --- | --- | --- |
| 视觉语言与品牌气质 | 8.5 / 10 | 有辨识度、克制、不模板化；三主题共用一套 token |
| 布局、响应式与高 DPI | 4.0 / 10 | 默认窗口与最小尺寸按大屏写死；单栏断点与最小宽度矛盾，触发后主操作不可达 |
| 状态完整性与反馈 | 6.0 / 10 | 空桌面 / 溢出 / 进度 / 两步确认齐全，但主按钮禁用态缺失、扫描期文案错位、关于页回调无反馈 |
| 无障碍与键盘 | 6.0 / 10 | 对比度 AA 全绿、模态焦点陷阱和统一焦点环做得不错；35 个图钉破坏 Tab 序，弹层焦点管理有漏 |
| 排版与细节工艺 | 7.5 / 10 | 字阶 / 间距 token 化彻底；图例与主题脚注有断行孤儿，印章遮挡核心内容 |
| 设计系统一致性 | 7.5 / 10 | 圆角 / 颜色 / 过渡已收口；阴影与 z-index 未 token 化，滚动条样式不统一 |
| 工程与可回归性 | 6.5 / 10 | 回归项多、覆盖广；脚本散、端口写死，本次审计发现的问题全部缺断言 |

## 二、已达标的方面（应保持）

1. **对比度**：3 主题 × 6 状态、1629 个文本节点全部达到 WCAG AA（全局最低 4.57 为松烟「工作」胶囊；果敢最低 5.25）；新增两步确认态三主题实测 5.21 / 5.70 / 5.68。
2. **焦点与模态**：全页统一 2px 朱砂 `outline`；关于页有 `inert` + Tab 循环 + 关闭归还焦点；主题菜单支持方向键 / Home / End / Esc；关闭后焦点正确回到触发按钮（真实鼠标操作实测无残留焦点环）。
3. **原生集成**：DWM 边框色与 WebView 首帧底色随主题同步（`lib.rs` 的 `set_window_theme` / `theme_native`）；关于页版本号从安装包读取。
4. **动效克制**：`prefers-reduced-motion` 全页覆盖（CSS + 脚本）；图钉脉冲 2 次即停。
5. **破坏性操作**：回到这里 / 清空记录改为行内两步确认，3 秒超时、Esc 复位、带 `aria-label` 与 live 播报。
6. **三主题一致**：松烟 / 青灯 / 果敢在同一骨架下只换 token，换肤瞬间无布局跳动。

## 三、P0 必改（影响可用性）

### P0-1 高 DPI / 小屏适配断裂：窗口放不下，单栏布局的主操作点不到

**证据**

- `src-tauri/tauri.conf.json`：`width: 1480`、`height: 930`、`minWidth: 1180`、`minHeight: 720`（逻辑像素），启动时没有按显示器工作区做任何收敛。
  - 1920×1080 @150%（极常见的笔记本 / 外接屏设置）→ 逻辑屏 1280×720，扣任务栏后工作区约 1280×680：默认窗口高 930 已超出整块屏幕，**最小高度 720 也大于工作区高度**，窗口无法完全落在屏内。
  - 1366×768 @125% → 逻辑屏 1093×614：最小窗口 1180×720 直接大于屏幕。
  - 1366×768 @100% → 工作区约 1366×728：默认 930 高同样放不下；minHeight 720 仅剩 8px 余量。
- 断点与最小宽度自相矛盾：单栏布局写在 `@media (max-width:1120px)`（`app/index.html:210, 244, 362`），而窗口最小宽度是 1180，**这段代码在桌面端永远走不到**；一旦因缩放 / 系统限制进入该宽度，布局是坏的：`.app { overflow: hidden }`（`app/index.html:56`）、`.body` 不滚动、左右两个面板各自内部滚动被固定高度截断。
- 实测 1120×720：`.body` 高度 668，但主按钮 `#ctaBtn` 位于 `top 1347 / bottom 1390`，与视口底相差 670px；`documentElement.scrollHeight = 720`、`appOverflow = hidden`，滚轮、键盘、滚动条都无法到达。1024×720、911×512、760×600 结果相同（图例、视图尺度、分组框、整理按钮、底栏全部不可见不可达）。对应截图 `tools/out/audit/probe_1120x720.png`、`probe_1024x720.png`。

**修改建议**

1. 启动时按主屏工作区收敛窗口：Rust 侧已有 `win32::work_area_and_origin`，在 `setup` 里取工作区，把窗口尺寸 clamp 到 `min(1480, workW × 0.92) × min(930, workH × 0.92)` 并居中；`tauri.conf.json` 的默认值只作大屏上限。
2. 把 `minWidth / minHeight` 降到「单栏布局修好后的真实下限」（建议先按 940×620 设计并实测）。
3. 修单栏布局的滚动归属：`@media (max-width:1120px)` 下取消双栏各自滚动，改为整页滚动（标题栏 sticky），例如 `.body { grid-template-columns: 1fr; overflow-y: auto; align-content: start }`、`.rules-panel / .preview-panel { overflow: visible }`，或让 `.app` 在该断点 `overflow-y: auto`；同时复核 `.pv-stage .surface { height: min(64vh, 560px) }` 在滚动容器里仍然成立。
4. 把「1120×680、1024×720、1366×768 下 CTA 在视口内且可点」写成自动化断言，并补截图。

### P0-2 主按钮禁用态缺失；读取桌面时按钮文案错写为「正在按规则落位…」

**证据**

- 空桌面与网格溢出时 `#ctaBtn.disabled = true`（`app/app.js:844`），但 `.cta` 只有 `.is-busy{opacity:.75}`、`.is-applying`、`.is-done` 三种样式，**没有 `:disabled` 规则**。
  - 实测空桌面：`disabled=true`，但 `background = rgb(191, 58, 27)`、白字、`opacity = 1`、`cursor = pointer`——看起来就是一枚亮红主按钮，点了毫无反应（`15_empty.png`）。
  - 溢出时按钮文字变为「网格放不下」，仍是亮红实底、`cursor: pointer`，与中间说明卡片重复，且视觉上像可点击（`16_overflow.png`）。
- `state.busy` 同时用于「首次读取桌面」「重新扫描」与「正在落位」：实测点击「重新扫描」的瞬间，CTA 立刻变成 `class="cta is-applying"`、文案「正在按规则落位…」并出现移动的进度线——此时并没有在落位。

**修改建议**

- 增加 `.cta:disabled:not(.is-done):not(.is-applying)` 的弱化态（纸底 / border `--line` / 文字 `--ink-2` / 无阴影 / `cursor: default`）；网格溢出建议把 CTA 弱化并保留卡片说明为主，空桌面可直接不渲染主按钮或同样弱化。
- 拆分 busy 语义：扫描阶段 CTA 文案「正在读取桌面…」且不加落位进度线；仅 `applying` 阶段使用现在的「正在按规则落位…」+ 进度线。

## 四、P1 本迭代建议修复

### P1-1 35 个图钉进入 Tab 顺序，键盘用户要穿过一整屏不可见按钮

- 实测初始态 81 个可聚焦元素，其中 **35 个是 `.pin`**（视觉 17px × `scale(.82)` ≈ 14×14，`opacity: 0`，仅 hover / focus-visible 时出现；命中区靠 `::before` 补到约 24px）。Tab 从「关闭上手条」之后连续经过 35 个图钉才到图例、视图控件、整理按钮（见 `tools/out/audit/tab_order.json` 第 32–66 项）。
- 建议：`.pin { tabindex="-1" }` 移出自然 Tab 序；图标区改为 roving tabindex（方向键在图标间移动一个可视光标，Enter / 空格切换固定，聚焦图标时同时显示图钉与名称）；若暂不做 roving，至少给预览框一个单一入口并在聚焦时提示「35 个图标，用图例或鼠标查看」，不要保留 35 个隐形停靠点。

### P1-2 自建规则弹层的键盘与语义缺口

- 键盘 Enter 打开弹层后焦点留在 `#addBtn`，Tab 进入第一个选项（可以）；但 **Esc 关闭后焦点掉到 `<body>`**（实测 `active = BODY`），没有回到触发按钮。
- `#pop` 无 `role` / `aria-label`；`#addBtn` 只有 `aria-haspopup="true"`，没有 `aria-controls`；实时试算区 `#crHit` 无 `aria-live`，读屏听不到「命中几个图标」；弹层开着时 Tab 可以越过最后一项直接走到背后的「整理记录」，弹层仍保持打开。
- 建议：`#pop` 设 `role="dialog" aria-label="自建规则"`（或 menu 语义），`#addBtn` 补 `aria-controls="pop" aria-haspopup="dialog"`；关闭时 `addBtn.focus()`；`#crHit` 加 `role="status" aria-live="polite"`；监听 `focusout`，焦点离开弹层即收起。

### P1-3 关于页「重新显示三步上手提示」点击后没有任何可见反馈

- 实测：在关于弹层里点击该按钮后，关于弹层仍开着（`aboutMask.hidden=false`），上手条已取消隐藏但被遮罩与 `inert` 的应用主体挡在后面（elementFromPoint 命中 `.about-mask`）。用户会以为按钮坏了。
- 建议：点击后先关闭关于（`state.aboutOpen = false; syncAbout()`），再显示上手条并 `scrollIntoView({ block: 'nearest' })`，焦点移到 `#onboardClose`；或按钮原地切换成「已重新显示，关闭本页即可看到」。

### P1-4 中文断行孤儿：图例与主题脚注出现单字 / 拆词

- `main.png` / `gallant.png`：图例脚注第 3 行只剩「列。」（「先竖后横，填满一列再换下一 / 列。」）。1280 宽度下图例缩到 168px：`.legend-hint` 末行 48px、`.legend-foot` 4 行末行 48px（实测 `probe3`）。
- 主题菜单脚注把「深浅色」拆成两行（「…Windows 的深浅 / 色自动切换…」，见 `04_theme_menu.png`）。
- 建议：按栏宽重写文案（hint →「悬停一组，联动高亮图标」；foot 拆成两行短句：「共 35 个图标 · 4 列 × 11 行」/「先竖后横，逐列填满」；theme foot →「跟随系统时随 Windows 深浅色自动切换，选择会随设置记住。」）；CSS 补 `text-wrap: pretty`（Chromium 117+ / 新版 WebView2 支持），必要处 `word-break: keep-all` 保护「深浅色」这类词。

### P1-5 1366×768 / 1280×720 下左栏必滚动，「整理记录」入口被推到首屏外且无滚动提示

- 实测未展开任何规则时左栏内容高 810px：1366×768 可视 716（差 94px），1280×720 可视 668（差 142px）。整理记录在第三段，默认落在首屏以下。当前 `.rules-panel` 滚动条未做样式，滚动迹象弱。
- 建议：`@media (max-height: 820px)` 收紧标题区（副标题与标题行距、段落 `margin`、规则行间距）争取 7 条规则 + 自建 + 整理记录在 720 高度内基本可见；给 `.rules-panel` 底部加渐隐提示与 thin 滚动条。

### P1-6 独立小热区低于自己定的 24px 标准

- 实测：「重新扫描」60×21px；「清空记录」48×17px；「回到这里」66×25.6px 刚过线；「重新显示三步上手提示」同为 12px 文本链接。
- 建议：独立操作统一 `min-height: 24px`（用 padding 或 `::before` 扩热区，视觉不变）；行内文本链接保留视觉但把纵向热区补足。

## 五、P2 品质打磨

1. **印章遮挡核心内容**：已整理态印章约 90×56px（纸底 94%、朱砂双线）钉在预览可见区正中，全览与放大下都会压住 2–3 个图标名和分区标签（`main.png`、`gallant.png`、`crop_chip.png`）。建议移到可见区右下 / 右上像页脚钤印，或入场动画后收成 36–40px 的小印常驻；时间已在底栏说明里。
2. **展开规则内容与标题列不对齐**：`.rule-extra { padding-left: 36px }` 让「组内排法」起于 x≈64，而规则名起于 x≈96（`02_rule_open.png`）。建议对齐文字列，或给展开区加一层浅底 inset 面板让它成为独立层级。
3. **自建规则弹层细节**：「0 个可归入」用朱砂红（危险色）显示 0 命中，语义过重；建议 0 命中用 `--ink-2`，非 0 再用强调色。弹层 378px 高、向上展开盖住大半规则列表，缺少明确层级，可考虑顶部标题行或改为左栏内嵌表单（编辑态尤其明显）。
4. **设计系统残项**：7 处阴影都是手写值（`.pop`、`.theme-pop`、`.about-card`、`.cta`、`.icon-tip`、`.pin-hint`、`.desk-block`），`z-index` 从 1 到 85 散落（30 / 60 / 70 / 85），建议补 `--sh-1..3`、`--z-*` token；滚动条只有 `.surface-view` 设了 `thin + ink`，`.rules-panel`、`.history-list`、`.about-body`、`.pop` 未设，Win10 上会露出系统粗滚动条，建议统一。
5. **空桌面状态**：图例脚注仍显示「共 0 个图标 · 1 列 × 1 行」，0 图标时这组数字没有意义；三步上手条仍引导点「就按这样整理」，而该按钮此时禁用（`15_empty.png`）。建议空桌面隐藏网格脚注、收起上手条或改文案。
6. **文本不可选中**：`.app { user-select: none }`（`index.html:57`）让规则条件（「包含：…」）、底栏错误提示、图例统计、标题都无法复制。建议只在按钮 / 画布 / 行控件上禁选，正文与提示恢复可选。
7. **语义细节**：`.legend-row` 用 `role="button"` + `tabindex=0`，但 Enter / 空格只重复聚焦高亮、没有 pressed 状态，且 7 行各占一个 Tab 停靠。若保留键盘联动，建议补 `aria-pressed` 语义或改为 `role="listitem"` + `aria-describedby`，并评估是否真的需要 7 个停靠点。
8. **11px 残留与口径**：`.history-seal` 11px 已 `aria-hidden="true"`（装饰印，可豁免），`.stamp small` 11px 在画布内，`.icon-label` 11.5px / `.zone-chip` 10px 随画布缩放属画布特例；建议在 README 的「画布外 ≥12px」口径里注明这两个例外，同时把 `.about-id h2 span`、`.about-steps li::before` 的 `12px` 字面量换回 `--fs1`。
9. **记录行信息三处重复日期**：印章「12.18」+ 行内「12.18 11:03 · 最近」+ 折叠态「最近 12.18 11:03」。行内可简化为「11:03 · 最近」，日期交给印章即可。

## 六、P3 工程与流程

1. **回归入口**：`tools/` 下 30+ 个脚本各自写死调试端口（9485–9540 一带有真实冲突风险），建议增加 `tools/ui-suite.mjs`：自动找空闲端口、串行执行、汇总 PASS/FAIL、保留失败截图；把本次审计的三尺寸可见性、图例断行、Tab 序、禁用态样式写成断言纳入套件。
2. **死代码**：`@media (max-width:1120px)` 与 `@media (max-width:680px)`（含 `.canvas { min-width: 600px }`）目前线上不可达；随 P0-1 一并处理并补走查图，否则每次读代码都会误判为有效适配。
3. **兼容性说明**：若采用 `text-wrap: pretty`，需要 Chromium 117+，建议在 README 记录最低 WebView2 版本口径。

## 七、建议的推进顺序

- **第一批（不动结构，收益最高）**：P0-2 主按钮禁用态与扫描文案 → P1-4 断行与文案 → P1-3 关于页回调 → P1-6 热区 → P1-1 最小改法（图钉移出 Tab 序）→ P2-1 印章位置 / P2-2 对齐。
- **第二批（改布局与窗口）**：P0-1 窗口尺寸收敛 + 单栏滚动 + minWidth 调整 + 三尺寸断言与截图；同时处理 P1-2 弹层焦点与语义、P1-5 短屏收紧。
- **第三批（体系与流程）**：P2 其余项、阴影 / z-index token、滚动条统一、`tools/ui-suite.mjs` 与 README 口径同步。

## 八、P0 修复记录（2026-12-18）

两项 P0 已修复并验证；P1 六项、P2 九项亦已在后续批次修复并验证（见 §9 / §10）；P3 尚未改动。

### P0-1 高 DPI / 小屏适配

- `src-tauri/src/lib.rs`：新增 `fit_window`，启动时用 `primary_monitor().work_area()` 与 `scale_factor` 计算初始逻辑尺寸和物理位置——不超过 1480×930，也不超过工作区的 92%，并在工作区内居中；副屏为负坐标、极小工作区也做了收敛。`setup` 中先 `set_size(LogicalSize)` 再 `set_position(PhysicalPosition)`。
- `src-tauri/tauri.conf.json`：`minWidth` 1180 → **940**，`minHeight` 720 → **520**（覆盖 1366×768@125% 逻辑工作区约 1093×574 的高度）。
- `app/index.html`：`@media (max-width:1120px)` 下 `.body` 改为 `display:flex; flex-direction:column; overflow-y:auto`，左右面板 `flex:none; overflow:visible`；由 `.body` 统一滚动，标题栏留在上方，主操作不再被 `.app` 的 `overflow:hidden` 裁掉。
- 验证：Rust 单测 `window_fit_respects_work_area_and_dpi` 覆盖 1920×1080@150%、1366×768@125%、1366×768@100%、2560×1440@100% 与负坐标副屏；`cargo test` 15 项通过。`tools/p0-ui-test.mjs` 实测 1366×768 / 1280×720 双栏 CTA 首屏可见可点；1120×680 / 1024×720 / 940×520 单栏整页可滚到底部、无横向溢出、底部时 CTA 完整落在视口内且 `elementFromPoint` 命中。截图输出在 `tools/out/p0/`。

### P0-2 主按钮禁用态与忙碌语义

- `app/index.html`：新增 `.cta:disabled:not(.is-done):not(.is-applying)` 弱化态（6% 墨色纸底、纸边、`--ink-2` 文字、无阴影、默认指针）；`theme.css` 青灯 CTA 阴影同步排除禁用态；`.app.is-busy .cta` 保留忙碌态透明度与进度指针。
- `app/app.js`：`state` 增 `busyLabel` 与 `applying`，用 `beginBusy(label, isApplying)` / `endBusy()` 统一收口。扫描桌面显示「正在读取桌面…」；撤销 / 回到记录显示「正在还原桌面…」；只有真正调用 `apply_layout` 时才显示「正在按规则落位…」并加 `is-applying` 进度线。
- 验证：`tools/p0-ui-test.mjs` 断言空桌面与网格溢出时 CTA 禁用、非朱砂实底、无阴影、无进度线；重新扫描瞬间文案为「正在读取桌面…」且无 `is-applying`；落位阶段才出现进度线；完成后回落「已整理」。三主题禁用态文字对比度实测 4.91 / 6.29 / 5.79；既有 `theme-test` 52、`p1` 20、`p2` 18、`r2` 20、`r3` 16、`rules-history` 24、`pin-overlap` 11 与对比度审计 1629 节点保持全绿。

## 九、P1 修复记录（2026-12-18）

六项 P1 全部修复；`tools/p1-batch-test.mjs` **47/47** 通过，既有回归（P0 41、P1 旧 20、P2 18、R2 20、R3 16、主题 52、记录 24、图钉配置 / 重叠 11、UX / 关于）保持全绿，对比度审计 1626 节点全 AA（最低 4.57）。截图与度量见 `tools/out/p1/`。

### P1-1 图钉退出 Tab 序，预览改为 roving tabindex

- `app/index.html`：`.icon:focus-visible .tile` 一圈 2px 朱砂焦点环、`.icon:focus-visible .pin` 同步显形；画布声明 `role="group"` 并给出「方向键移动，回车固定或松开」的可访问说明。
- `app/app.js`：`rebuildIcons()` 给每个 `.icon` 设 `role="button"`、`aria-pressed`、动态 `aria-label`，图钉按钮改 `tabindex="-1" aria-hidden="true"` 退为纯指针命中区；整块预览只留一个 `tabindex="0"` 停靠点，方向键按图标中心坐标选同行 / 同列最近邻，回车 / 空格切换固定并走 `aria-live` 播报。`paint()` 收尾时按仍持有的图标焦点补回分组高亮。
- 实测：可聚焦总数 **81 → 46**，Tab 从视图切换直接进预览、再 Tab 直接到图例；聚焦时图钉 `opacity=1`、焦点环 2px；方向键与回车 / 空格切换通过。

### P1-2 自建规则弹层的语义与焦点闭环

- `app/index.html` / `app/app.js`：`#pop` 为 `role="dialog" aria-label="自建规则"`，`#addBtn` 补 `aria-controls="pop" aria-haspopup="dialog"`；`#crHit` 为 `role="status" aria-live="polite"`，试算结果会播报。
- 新增统一 `closePop(returnFocus)`：Esc / Shift+Tab 边界把焦点还给打开它的触发按钮（编辑态还给「编辑条件」入口）；Tab 越过末项时先收起弹层再落到背后「整理记录」；`focusout` 检测焦点离开弹层即收起；新增规则后焦点落到新规则标题，编辑保存后回到该规则标题。
- 修复编辑弹层从规则行内打开时被 `document` 「点外面收起」立刻关掉的问题（编辑入口 `stopPropagation`）。

### P1-3 上手提示回调有可见反馈

- 关于页点击「重新显示三步上手提示」：先 `state.aboutOpen=false; syncAbout()` 解除遮罩与 `inert`，再 reset 上手条、`scrollIntoView({block:'nearest'})`、焦点移到 `#onboardClose`。1280×720 与 1024×720 下上手条均命中 `elementFromPoint` 且完整在视口内。

### P1-4 断行孤儿

- 图例提示改为「悬停一组，联动高亮图标」；脚注改为三条独立短行「共 N 个图标 / C 列 × R 行 / 先竖后横，逐列填满」（有固定项再补一条）；主题脚注改为「选『跟随系统』时，随 Windows 外观自动切换；选择会随设置记住。」，不再出现「深浅 / 色」。相关文本块统一补 `text-wrap: pretty`，`.legend-foot .lf` 按块布局。
- 逐字符 Range 量行盒：1480×930 / 1366×768 / 1280×720 下图例提示均单行、脚注 3 行无单字，主题脚注 2 行末行仍有 12 字。

### P1-5 短屏左栏一屏可见 + 滚动提示

- `@media (min-width:1121px) and (max-height:820px)` 收紧标题字号 / 副标题下边距 / 段间距 / 规则行内边距：左栏内容 810px → 716px（1366×768 可视 716）或 668px（1280×720 可视 668），「整理记录」与脚注默认落在首屏内。
- `.rules-panel / .preview-panel / .pop / .history-list / .about-body` 统一细滚动条；左栏展开内容后 `is-scrollable` 启用底部 sticky 渐隐，滚到底切 `is-at-end` 让位，避免遮住最后一行。

### P1-6 热区补齐

- 「重新扫描」「清空记录」「编辑条件」「移除规则」「重新显示上手提示」改为 `display:inline-flex; align-items:center; min-height:24px`（确认态 / 下划线视觉保留）；图钉与分组开关继续靠 `::before` 外扩到 27×27 / 38×26。1480×930 下逐控件扫描无其他 <24px 的可见交互控件。

## 十、P2 修复记录（2026-12-18）

九项 P2 全部修复；`tools/p2-batch-test.mjs` **26/26** 通过，既有回归（P0 41、P1 批次 47、P1 旧 20、P2 旧 18、R2 20、R3 16、R4 对比度审计、主题 52、记录 24、图钉配置 / 重叠 11、UX / 关于）保持全绿，对比度审计 1626 节点全 AA。截图与度量见 `tools/out/p2/`。

### P2-1 印章收成右下页脚小钤

- `app/index.html` / `app/app.js`：印章从预览可见区正中（`top/left:50%` + `translate(-50%,-50%)`，约 90×56px）改为右下角 `right/bottom:14px`，本体只留「已整理」三字，实测 **57×28px**；时间写入 `.stamp-time`（视觉隐藏但 `textContent` 保留供自检）与印章 `title`，悬停可见。入场 `stampIn` 动画保留一次，关键帧去掉居中 translate，改为就地缩放回弹。
- 实测印章距可见区右边 13px / 下边 12px，不再与画布中心图标十字相交；既有 `e2e_desksort.mjs` / `uitest.mjs` 读取 `#stampTime` 继续有效。`tools/ux-test.mjs` 的两条「印章居中」旧断言同步改为「右下角」。

### P2-2 展开区改为浅底 inset 面板

- `app/index.html`：`.rule-extra` 由 `padding-left:36px` 的裸缩进改为 `margin:2px; padding:8px; border:1px solid var(--line-soft); border-radius:var(--r-sm); background:color-mix(in srgb,var(--ink) 3%,var(--paper))`，成为独立层级。实测展开区左边 x=30 与规则行 x=28 对齐（差 2px），不再是内容错位到 x≈64。

### P2-3 弹层标题层级与 0 命中口径

- `app/app.js` / `app/index.html`：自建规则弹层顶部新增 `.pop-head`（新建「再加一条规则 / 自建 · 优先匹配」，编辑「编辑自建规则 / 改条件」），浮层身份一眼可辨。分类选项的「N 个可归入」在 N=0 时加 `.is-zero` 用 `--ink-2`，只有真的命中才用朱砂强调；实测 0 命中文字色 `rgb(90,106,95)`，不再是危险红。

### P2-4 阴影 / 层级 token 化与滚动条统一

- `app/index.html` / `app/theme.css`：新增 `--sh-1/2/3`（按高度三级，色相由主题 `--shade-rgb` 决定）与 `--z-block/icon/chip/seal/tip/hint/pop/modal/menu/toast`。7 处手写投影（`.pop`、`.theme-pop`、`.about-card`、`.cta`、`.icon-tip`、`.pin-hint`、果敢 `.desk-block`）与散落的 `z-index:30/60/70/85` 全部换成 token，DOM 实测 `.pop` 层级 30、`.about-card` 投影由 sh-3 展开正确。
- `.surface-view,.rules-panel,.history-list,.about-body,.pop` 共用 `scrollbar-width:thin` 与 `scrollbar-color`，消除 Win10 系统粗滚动条。

### P2-5 空桌面状态

- `app/app.js`：`syncActions()` 给 `.app` 加 `onboard-empty` 状态，上手条第三步改为「扫描到图标后，就能按规则整理」，不再引导去点禁用的「就按这样整理」；`renderLegend()` 在 0 图标时脚注输出「桌面暂时没有图标，扫描后这里会显示分组。」，不再显示无意义的「共 0 个图标 / 1 列 × 1 行」。1480×930 与 1280×720 均实测通过。

### P2-6 正文可选中

- `app/index.html`：移除 `.app { user-select:none }`，改为仅 `button,.canvas,.rule-row,.legend-row` 禁选。实测应用容器与 `.rules-sub` 为 `user-select:auto`，按钮仍为 `none`；规则条件、错误提示、图例统计、标题均可复制。

### P2-7 图例语义与停靠点

- `app/app.js`：`#legendRows` 为 `role="list"`，每行 `role="listitem"`；7 行采用 roving tabindex —— 整组只占 **1 个** Tab 停靠点，方向键（上下 / 左右）在组内循环移动，聚焦触发联动高亮，`focusRule` 内部保留 `view-before` 保护。既保留键盘联动，又不再让 7 行各占一个停靠点。`tools/pin-config-test.mjs` 旧断言（tabindex=0 + role=button + Enter）同步改为新语义。

### P2-8 字号口径

- `app/index.html`：`.about-id h2 span`、`.about-steps li::before` 的 `12px` 字面量换回 `--fs1`。README 记录「画布外说明文字 ≥12px」口径与例外（装饰印章 aria-hidden、画布内随缩放的小字属画布特例）。

### P2-9 记录行日期去重

- `app/app.js`：行内时间从「12.18 11:03 · 最近」精简为「11:03 · 最近」，日期交给左侧日期签（`.history-seal`）；完整日期写入行 `title` 属性，信息不丢。折叠态仍保留「最近 12.18 11:03」。

### 未纳入本批（P3 工程项）

`tools/ui-suite.mjs` 统一回归入口、`@media (max-width:680px)` 死代码清理、README 的 `text-wrap: pretty` / WebView2 最低版本口径留待 P3。
