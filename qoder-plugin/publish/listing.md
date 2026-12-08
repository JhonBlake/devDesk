# 上架文案

## 中文

**名称**：DevDesk

**简介**：离线开发工具箱，集成 JSON、JWT、SQL、Cron、正则、加解密、二维码、截图录屏和每日工作记录。

**详细说明**：

DevDesk 是一个在 Qoder 内打开的开发工具箱，包含 18 个常用工具，打开即可使用，不需要配置。

主要工具：

- 开发与调试：JSON 工作台、JWT 工具、请求构建器、正则测试、文本比对、Cron 表达式、SQL 工具、结构化对比
- 转换与安全：文本批处理、时间转换、编码转换、配置转换、加密与摘要、随机密码
- 日常与效率：二维码、颜色助手、截图与录屏、每日工作

使用方式：

1. 安装后从全局入口或会话入口打开 DevDesk。
2. 在左侧选择工具，或在顶部搜索框中按名称或关键词查找。
3. 右上角可以切换简体中文、英文以及浅色或深色主题。

数据与隐私：

- 插件不调用模型，工具内容不会发送给模型。
- 插件不访问外网。页面与插件服务之间只在本机通信。
- 每日工作的笔记和灵感保存在本机 Qoder 插件数据目录下的 `devdesk` 文件夹中，不上传。
- JWT、密码、密钥只在内存中处理，关闭页面后不保留。
- 插件不读取 DevDesk 桌面版的数据，两者的数据相互独立。

运行要求：

- 仅支持 Qoder Desktop，使用 Qoder 自带的 Node.js 运行，不需要另外安装。
- 不需要账号，不需要网络，不需要任何密钥或令牌。
- 截图与录屏需要你授权屏幕共享。

已知限制：

- 导出的单个文件最大 12 MiB，录屏达到上限会自动停止，单次录屏最长 5 分钟。
- 截图与录屏通过 Qoder 的屏幕共享选择窗口选取内容，不提供按显示器框选。
- 读取剪贴板和屏幕取色是否可用，取决于 Qoder 内置浏览器、应用容器和系统权限的支持。
- 插件没有可供模型调用的工具，所以不提供对话示例提示词；所有操作都在页面中完成。

## English

**Name**: DevDesk

**Summary**: An offline developer toolbox with JSON, JWT, SQL, Cron, regex, cryptography, QR codes, screen capture and daily work notes.

**Description**:

DevDesk is a developer toolbox that opens inside Qoder. It bundles 18 everyday tools that work immediately after installation, with no setup.

Tools:

- Development and debugging: JSON Workbench, JWT, Request Builder, Regex Tester, Text Diff, Cron, SQL, Structured Diff
- Conversion and security: Text Batch, Time Converter, Encoding Converter, Config Converter, Crypto and Hashing, Password Generator
- Daily use: QR Code, Color Helper, Screenshot and Recording, Daily Notes

How to use it:

1. Open DevDesk from its global entry point or from a conversation.
2. Pick a tool in the sidebar, or search by name or keyword.
3. Switch between Simplified Chinese and English, and between the light and dark theme, in the top right corner.

Data and privacy:

- The plugin never calls a model, and tool input is never sent to a model.
- The plugin makes no network requests. The page talks only to the plugin's own local service.
- Daily notes and ideas are stored on your machine, in the `devdesk` folder of Qoder's plugin data directory.
- JWTs, passwords and keys are handled in memory only and are not kept after the page closes.
- The plugin does not read data from the DevDesk desktop app.

Requirements:

- Qoder Desktop. The plugin runs on the Node.js bundled with Qoder; nothing else needs to be installed.
- No account, no network, no keys or tokens.
- Screenshot and recording need your permission to share the screen.

Known limitations:

- Exported files are limited to 12 MiB each. A recording stops automatically at that limit or after 5 minutes.
- Screen capture uses Qoder's screen sharing picker; selecting a monitor or region inside the page is not available.
- Clipboard reading and the screen color picker depend on what Qoder's built-in browser, the app container and your system permissions allow.
- The plugin exposes no model-callable tools, so there are no example prompts; everything happens in the page.
