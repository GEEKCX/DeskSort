; 桌序 DeskSort —— 自定义简体中文安装文案
; 基于 Tauri 内置 SimpChinese.nsh，将展示产品名统一为「桌序」，
; 并在检测到旧版时明确说明“升级会保留排序规则与数据”。
; 注意：安装目录、注册表卸载键、快捷方式仍使用 PRODUCTNAME=DeskSort（见 installer.nsi），
;       以保证旧版本检测与升级路径不受影响。

LangString addOrReinstall ${LANG_SIMPCHINESE} "添加/重新安装组件"
LangString alreadyInstalled ${LANG_SIMPCHINESE} "已安装"
LangString alreadyInstalledLong ${LANG_SIMPCHINESE} "桌序 ${VERSION} 已安装。选择要执行的操作后点击“下一步”继续。$\n$\n升级安装会保留你现有的排序规则、软件设置和桌面数据，无需担心丢失。"
LangString appRunning ${LANG_SIMPCHINESE} "{{product_name}} 正在运行！请先关闭后再继续。"
LangString noPermissionToCloseApp ${LANG_SIMPCHINESE} "权限不足，无法关闭 {{product_name}}，请手动关闭后重试。"
LangString appRunningOkKill ${LANG_SIMPCHINESE} "{{product_name}} 正在运行！$\n点击“确定”强制结束它。"
LangString chooseMaintenanceOption ${LANG_SIMPCHINESE} "选择要执行的操作。"
LangString chooseHowToInstall ${LANG_SIMPCHINESE} "选择安装桌序的方式。"
LangString createDesktop ${LANG_SIMPCHINESE} "创建桌面快捷方式"
LangString dontUninstall ${LANG_SIMPCHINESE} "不要卸载（直接升级，保留数据）"
LangString dontUninstallDowngrade ${LANG_SIMPCHINESE} "不要卸载（此安装包禁止不卸载就降级）"
LangString failedToKillApp ${LANG_SIMPCHINESE} "无法结束 {{product_name}}。请手动关闭后重试。"
LangString installingWebview2 ${LANG_SIMPCHINESE} "正在安装 WebView2 运行环境..."
LangString newerVersionInstalled ${LANG_SIMPCHINESE} "检测到已安装更新版本的桌序！$\n不建议安装更旧的版本。$\n$\n如果确实需要安装此旧版本，建议先卸载当前版本。选择要执行的操作后点击“下一步”继续。"
LangString older ${LANG_SIMPCHINESE} "较旧的"
LangString olderOrUnknownVersionInstalled ${LANG_SIMPCHINESE} "系统中已安装版本为 $ExistingVersionKind 的桌序。$\n$\n升级安装会保留你现有的排序规则、软件设置和桌面数据。选择要执行的操作后点击“下一步”继续。"
LangString silentDowngrades ${LANG_SIMPCHINESE} "此安装包已禁用降级，无法进行静默安装，请使用图形界面安装。$\n"
LangString unableToUninstall ${LANG_SIMPCHINESE} "无法卸载！"
LangString uninstallApp ${LANG_SIMPCHINESE} "先卸载桌序，再安装（会清除已有数据）"
LangString uninstallBeforeInstalling ${LANG_SIMPCHINESE} "先卸载再安装（将清除数据）"
LangString unknown ${LANG_SIMPCHINESE} "未知"
LangString webview2AbortError ${LANG_SIMPCHINESE} "WebView2 安装失败！缺少它程序无法运行，请重启安装程序重试。"
LangString webview2DownloadError ${LANG_SIMPCHINESE} "错误：下载 WebView2 失败 - $Webview2DownloadResult"
LangString webview2DownloadSuccess ${LANG_SIMPCHINESE} "WebView2 运行环境下载成功"
LangString webview2Downloading ${LANG_SIMPCHINESE} "正在下载 WebView2 运行环境..."
LangString webview2InstallError ${LANG_SIMPCHINESE} "错误：安装 WebView2 失败，错误码：$Webview2InstallExitCode"
LangString webview2InstallSuccess ${LANG_SIMPCHINESE} "WebView2 运行环境安装成功"
LangString deleteAppData ${LANG_SIMPCHINESE} "同时删除应用数据（快照、设置等，卸载时慎用）"
