# DevDesk

离线、便携的开发工具箱，把 JSON、JWT、请求转换、文本处理、截图录屏和每日工作记录放在一个桌面应用里。

无需账号，已打包版本无需安装 Node.js 或其他运行时。支持**简体中文 / English**，工具计算在本机完成。

**当前版本：1.0.8 · 已验证分发平台：Windows x64 · 18 个工具**

[查看 1.0.8 发布说明](RELEASE_NOTES_1.0.8.md)

## 快速开始

1. 在本仓库的 Releases 页面下载 `DevDesk-1.0.8-Windows-x64-FastStart.zip`。
2. 将 ZIP **完整解压**到自己具有写权限的固定文件夹。
3. 打开解压后的 `DevDesk` 文件夹，双击 `DevDesk.exe`。
4. 在右上角选择简体中文或 English；关闭并重新打开后保留选择。

不要在压缩包预览窗口内直接运行，也不要只取出或移动 `DevDesk.exe`。程序需要同目录下的运行时、资源与许可证文件。

首次运行后，目录大致如下：

```text
DevDesk/
├── DevDesk.exe
├── resources/
├── locales/
├── data/                 # 运行后生成，发布包不含用户数据
│   ├── notes.json        # 每日工作笔记
│   ├── ideas.json        # 灵感条目与未提交草稿
│   └── runtime/          # 本地运行配置，包括界面语言偏好
└── 其他运行时及许可证文件
```

ZIP 快速启动版避免了单文件便携 EXE 每次启动时的自解压步骤，但首次启动仍可能受到磁盘、缓存和安全软件扫描影响，不保证固定启动耗时。

当前 Windows 包未进行代码签名，系统或企业安全策略可能提示或阻止运行、上传。请核对下载来源与[发布说明中的 SHA256](RELEASE_NOTES_1.0.8.md#文件校验)，不要关闭安全软件或绕过组织策略。校验值用于比对文件，不能替代可信发布者签名。

## 功能一览

| 工具 | 主要能力 |
| --- | --- |
| JSON 工作台 | 格式化、压缩、可视化树、全局搜索、复制路径和值；大文件后台解析，保留数值原文精度 |
| JWT | 解析 Header / Payload、验证签名、生成 Token |
| 请求构建器 | 导入 cURL / IDEA HTTP Client 文本并填充参数，生成不同终端适用的 cURL 或 `.http` 文本 |
| 正则测试 | JavaScript 正则表达式测试、匹配结果展示、隔离执行与超时保护 |
| 文本比对 | 逐行比较文本，突出新增、删除及差异 |
| Cron | Linux / Spring / Quartz 表达式、常用预设、校验和下次运行时间预览 |
| SQL 工具 | MySQL / PostgreSQL 文本格式化、压缩、IN 列表生成和参数还原 |
| 结构化对比 | 按字段路径比较 JSON / YAML / Properties，查看新增、删除及变更 |
| 文本批处理 | 去重、排序、清理、分隔符转换、前后缀及引号处理、标识符命名转换 |
| 时间转换 | 时间戳与日期互转、秒和毫秒换算为时长、本地时间 / UTC |
| 编码转换 | URL 编解码、UTF-8 文本与 Base64 互转 |
| 配置转换 | YAML / Properties 互转，保留业务注释，可选择是否输出恢复元数据 |
| 加密与摘要 | MD5 / SHA 摘要、AES / RSA / SM4 加解密 |
| 随机密码 | 使用密码学安全随机源，可配置长度、数量及字符类型 |
| 二维码 | 生成带图标的二维码，离线识别本地图片或剪贴板中的二维码 |
| 颜色助手 | HEX / RGB / HSL 转换与预览、应用外多屏取色 |
| 截图与录屏 | 选区截图自动复制到剪贴板、文字与图形标注、裁剪；全屏或区域录屏，MP4 / WebM |
| 每日工作 | 按日期记录笔记、多天汇总复制、快速添加灵感、保留未提交草稿 |

### 使用体验

- 代码编辑区域提供语法高亮；大文本等不适合高亮的场景会回退为普通文本。
- 18 个工具支持中英界面；侧栏可用中文或英文工具名搜索。
- 切换语言不会清空输入、重置结果或改写笔记、代码、二维码内容及导出文本。
- 每日工作和灵感自动保存；正常关闭窗口时会等待保存，保存失败会提示并取消关闭。
- 支持明暗主题。Windows 使用 `Ctrl+K` 搜索工具，`Ctrl+Enter` 执行当前支持的转换或操作；macOS 对应 `Cmd`。

## 数据、隐私与离线边界

**应用离线运行，不等于开发环境首次准备也无需联网。** 已打包应用不依赖在线接口、在线语言包或自动更新服务，应用内阻断 HTTP、HTTPS、WebSocket 等远程请求。

请求构建器只生成文本，不发送请求或执行命令；SQL 工具不连接数据库、不执行 SQL；Cron 工具不是任务调度器；二维码识别不会自动打开识别出的链接。

普通工具输入、Token、密码和密钥不由应用自动保存为历史记录。每日工作笔记、灵感条目与草稿会以**明文 JSON** 保存到 `data`，它不是加密保险库，请勿用其长期保管密钥或其他敏感信息。

界面语言等偏好保存在 `data/runtime` 的本地配置中。用户主动复制、导出、截图或录屏产生的内容由系统剪贴板和所选保存目录管理；剪贴板历史、备份或同步软件的行为不受 DevDesk 控制。

### 备份与升级

1. 停止录屏，正常关闭旧版，确认笔记与灵感保存完成。
2. 备份旧版旁的整个 `data` 文件夹，而不只是其中某一个 JSON 文件。
3. 将新版 ZIP 完整解压到新目录，在首次启动前把原 `data` 复制到新版 `DevDesk.exe` 旁。
4. 启动新版，检查工作笔记、灵感及语言偏好；确认无误后再处理旧目录。

迁移位置时移动整个应用文件夹及其 `data`。不要让两份同时运行的应用共享一套数据，也不要直接把新版空目录覆盖到尚未备份的用户数据上。开发模式使用项目根目录下的 `data`。

macOS 构建版本的数据位于完整 `DevDesk.app` **旁边**，不是 `.app` 内部；目录不可写或处于临时隔离运行位置时会提示并停止启动。

## 使用限制

- JSON 单次输入上限为 100 MiB；超过 2 MiB 的文本不放入文本编辑器，使用后台解析与树视图。树展开深度最多 64 层，全局搜索最多展示 100 条结果。
- Properties 普通值按字符串处理；配置转换尽量保留业务注释，不保证原始空白和排版逐字往返。需要类型或结构恢复信息时可开启恢复元数据。
- JWT 解码成功不代表签名有效。Base64 是编码，不是加密；摘要不能解密。MD5 / SHA-1 仅用于旧系统兼容，不应用于新的密码存储方案。
- SQL 格式化是文本辅助，不是完整的 SQL 语义或语法验证器；正则采用 JavaScript 语法。
- 录屏当前不含音频，单次最长 30 分钟。屏幕功能及 MP4 / WebM 可用性受系统权限、编解码器与设备环境影响。
- 系统对话框的部分控件、未知第三方诊断和用户原文可能保持系统语言或原始语言；界面切换不负责翻译业务内容。

## 平台支持

| 平台 | 当前状态 |
| --- | --- |
| Windows x64 | 1.0.8 快速启动 ZIP 已完成成品启动、离线拦截、保存与重启验证 |
| macOS arm64 / x64 | 已有本机构建入口，配置最低 macOS 13；尚无本次发布成品，未完成真实 Mac 验收 |
| Linux / iOS | 当前未提供发布包或平台验证 |

本次下载附件仅为 Windows x64 ZIP。macOS 默认构建使用本地 ad-hoc 签名，不等于 Developer ID 签名或 Apple 公证，也不保证 Gatekeeper 免提示。

## 本地开发

主要技术：Electron 45.3.3、React 19.2、esbuild、electron-builder。具体依赖及锁定版本见 `package.json` 和 `package-lock.json`。

建议使用 Node.js 24.x 和 npm，在目标操作系统上准备依赖。以下命令在**项目根目录的终端直接执行**，不需要另存为脚本文件：

```sh
npm ci
npm start
```

`npm start` 会先构建前端，再启动 Electron。首次 `npm ci` 通常需要下载 npm 依赖及对应平台的 Electron 运行时；离线开发或构建应预先准备完整、可信的依赖与构建工具缓存。不要把 Windows 的 `node_modules` 直接复制到 Mac 当作可用环境。

### 测试

```sh
npm test
npm run build
node scripts/i18n-check.cjs
node scripts/syntax-check.cjs
```

`npm test` 运行单元测试；后两项为中英界面与语法高亮的桌面自动化回归，需要可用的图形桌面和 Electron。图形测试应串行执行，测试期间不要操作测试窗口；相关测试可能临时操作剪贴板，并在结束时尝试恢复。

### Windows 打包

在 Windows x64 环境中，准备完整的 `node_modules/electron/dist` 后，可生成单文件便携 EXE：

```sh
npm run dist:win -- --publish never
```

该命令生成的是 `release/final/DevDesk-1.0.8-Windows-x64.exe`，**不会直接生成快速启动 ZIP**，也不会上传 GitHub。

构建与验证 1.0.8 快速启动 ZIP 的流程如下：

```sh
npm run build
node scripts/prepare-runtime.cjs
npx --no-install electron-builder --win --x64 --dir --publish never -c.directories.output=release/1.0.8-verified
node scripts/verify-package.cjs release/1.0.8-verified
node -e "require('node:fs').mkdirSync('release/final', { recursive: true })"
node scripts/zip-release.cjs
```

按顺序执行，仅在上一步成功后继续。包内容检查脚本会创建所需的测试产物目录；ZIP 脚本在临时目录内解压、逐文件核验，并实际启动应用检查保存与重启，适合交互式 Windows 桌面环境，不是纯压缩命令。

最终文件为 `release/final/DevDesk-1.0.8-Windows-x64-FastStart.zip`。脚本拒绝覆盖已存在的同名 ZIP；已有文件可使用以下命令重新检查，仍需保留同版本的 `release/1.0.8-verified/win-unpacked` 作为比对来源：

```sh
node scripts/zip-release.cjs --check
```

版本升级时，上述目录名应与 `package.json` 的版本一致。打包工具缺失的依赖或缓存可能仍需事先联网准备；遇到验证或临时目录清理错误，应检查终端信息与 `tests/artifacts` 中的结果，不能忽略失败退出码。自建包不应照搬正式发布包的 SHA256，应单独计算校验值。

### macOS 构建入口

必须在 Mac 本机准备对应架构的完整 Darwin Electron 运行时；Windows / Linux 不能通过该入口交叉打包。准备好环境后，在 Mac 终端执行：

```sh
npm run check:mac
npm run dist:mac
```

默认构建本机架构的 ZIP，输出到 `release/mac`。可使用 `npm run dist:mac:arm64`、`npm run dist:mac:x64` 或 `npm run dist:mac:all` 指定架构，但须先备齐相应运行时。

`check:mac` 仅做静态前提检查，不代表签名、打包或实机验收通过。完整的运行时准备、可选 DMG、签名边界与验收要求见 [macOS 构建说明](macOS构建说明.txt)。

## 项目结构

```text
src/                    # Electron 主进程、预加载桥、工具逻辑
  renderer/             # React 界面与工具组件
  locales/              # 本地英文语言资源
public/                 # 静态页面及本地资源
assets/                 # 应用图标
scripts/                # 构建、打包与回归验证
tests/                  # 单元测试
```

构建会生成 `dist`、`.build` 及 `release` 等目录，测试输出位于 `tests/artifacts`。

## 发布源码前

发布源码与上传应用附件是两件事：源码放仓库，约 155.3 MiB 的 Windows ZIP 放 **GitHub Release Assets**，不要作为普通源码文件提交。

当前项目尚未配置 `.gitignore`。上传前应排除各级 `data`、`node_modules`、`.build`、`dist`、`release`、`tests/artifacts`、`.idea` 及个人临时文件；保留源码、构建脚本、测试源码、静态资源和依赖清单。尤其不要把笔记、灵感、截图、测试日志中的个人路径或签名凭据一并公开。

## 许可证

本项目目前尚未指定开源许可证。公开源码不等于授予任意使用、修改或再分发许可；正式以开源项目发布前，请维护者明确许可并补充 `LICENSE`。

第三方依赖遵循各自许可证，分发应用时应保留随包提供的许可声明。
