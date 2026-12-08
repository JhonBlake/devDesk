# DevDesk 上架材料清单

本目录是向 Qoder 开放平台提交 DevDesk 时需要填写的材料。安装包是 `../dist/devdesk-0.1.0.zip`。

## 提交入口

- 发布中心：<https://open.qoder.com/>，进入「我的扩展 → 开始发布」，类型选择 Plugin。
- 客户端入口：扩展 → 插件 → 添加插件 → 发布到公开市场（是否显示取决于账号和地区）。
- 首次提交前需要先完成发布者资料与认证，见 [官方说明](https://docs.qoder.com/developers/publishing/publisher-profile)。

## 需要上传的文件

| 材料 | 文件 | 要求 |
| --- | --- | --- |
| 插件包 | `../dist/devdesk-0.1.0.zip`（约 0.4 MB） | ZIP 不超过 20 MB，根目录直接包含 `.qoder-plugin/plugin.json` |
| 图标 | `icon.png`（256×256） | 不超过 1 MB |
| 展示截图 | `screenshots/`，最多选 6 张 | 16:9，每张不超过 1 MB |
| 自测报告 | `self-test-report.md` | Markdown 即可，提交前补全标为「待验证」的条目 |
| 介绍文案 | `listing.md` | 填入表单的名称、简介、详细说明 |

## 推荐的 6 张截图

1. `screenshots/01-json-zh.png` JSON 工作台
2. `screenshots/02-json-dark.png` 深色主题
3. `screenshots/04-sql-zh.png` SQL 工具
4. `screenshots/05-cron-zh.png` Cron 表达式
5. `screenshots/07-diff-zh.png` 文本比对
6. `screenshots/08-notes-zh.png` 每日工作

备选：`screenshots/06-jwt-zh.png`（JWT 解析，画面中是演示用的无效签名）和 `screenshots/03-json-en.png`（英文界面）。

## 重新生成

```bash
npm run build && npm run pack
npm run screenshots
```

截图由测试宿主加载真实插件页面生成，分辨率 1280×720。
