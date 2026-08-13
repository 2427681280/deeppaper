# DeepPaper

DeepPaper 是一款开源、本地优先的桌面效率工具，将智能剪贴板、文献阅读助手和 Linux/Git 指令库整合在一个随用随取的侧边栏中。它能自动记录并分类文本、图片、文档与媒体内容，提供搜索、收藏、备注、预览和历史管理；支持导入 PDF 文献，并通过兼容 OpenAI 的模型完成内容总结与翻译；同时内置 186 条按功能分类的 Linux/Git 常用指令，支持一键复制和添加带备注的自定义指令。剪贴板数据与个人配置默认保存在本机，在提升工作效率的同时兼顾隐私与可控性。

项目当前版本为 **1.0.18**。Windows 版本已经过完整打包和回归验证；macOS 构建目标已经配置，但仍需要更多真实设备测试与签名工作。

## 核心功能

### 智能剪贴板

- 每 500 ms 检查剪贴板，并在应用激活、窗口聚焦和系统唤醒时立即补查。
- 自动分类文字、图片、Word、PDF、PPT、视频、文献片段和其他文件。
- 图片以 PNG 保存在本机；文件记录保留原始路径，可复制或交给系统默认应用打开。
- 支持全文搜索、收藏、备注、再次复制、回收站、恢复和永久删除。
- 历史列表不限制 100 条，按自然日分组；日期标题可以折叠并记住状态。
- 普通内容支持 3、7 或 30 天保留策略；收藏和文献记录不会自动过期。

### 边缘侧边栏

- 支持多显示器，只在目标屏幕右侧且位于侧边栏垂直范围内时触发。
- 约 100 ms 边缘停留唤醒、220 ms 离开等待和 220 ms 滑动动画。
- 无边框、透明、置顶、托盘常驻，支持主题色、透明度和 340–500 px 宽度设置。
- 隐藏十秒后销毁 Renderer，后台保持最小 Electron 双进程形态。

### 快速预览

- 列表项悬停一秒后显示跟随鼠标的 Quick Look 预览。
- 支持文本、图片和 PDF 第一页预览。
- PPTX 优先读取内嵌缩略图，Windows 下可尝试系统缩略图。
- 文件条目可双击使用系统默认应用打开。

### Linux / Git 指令库

- 内置 186 条 Linux 与 Git 指令，按文件、进程、网络、服务、分支、合并、撤销等功能分类。
- 支持分类折叠、关键词搜索和单击复制。
- 删除目录、强制重置等高风险指令带有醒目标记，应用只复制、不会执行。
- 支持新增、编辑、备注和删除自定义指令；自定义内容保存在本机 SQLite 数据库。

### AI 与文献库

- 支持 OpenAI Chat Completions 兼容接口，可配置 Base URL、模型和 API Key。
- 可接入 OpenAI、DeepSeek 或其他提供兼容接口的模型服务。
- 支持结构化文献总结，输出创新点、研究方法和综述总结。
- 自动识别主要语言并进行中英互译。
- 可提取 PDF 全文、分段分析并导入永久文献库。
- API Key 通过 Electron `safeStorage` 加密，不暴露给渲染进程。

## 技术架构

| 层级 | 技术 |
| --- | --- |
| 桌面运行时 | Electron 35 |
| 界面 | React 18、TypeScript、Tailwind CSS |
| 状态管理 | Zustand |
| 本地存储 | better-sqlite3 |
| PDF | pdf-parse、PDF.js |
| 构建与安装 | Vite、electron-builder、NSIS |

主要目录：

```text
electron/main/       Electron 生命周期、剪贴板、数据库、AI、PDF 与安全 IPC
electron/preload/    contextBridge 安全接口
electron/shared/     主进程共享类型
src/components/      React 界面组件
src/data/            内置 Linux/Git 指令目录
src/store/           Zustand 应用状态
scripts/             回归测试和资源脚本
assets/              应用、任务栏与托盘图标
```

## 开发环境

要求：

- Node.js 20+
- pnpm
- Windows 10/11 或 macOS

安装依赖并启动开发环境：

```bash
pnpm install --frozen-lockfile
npm run dev
```

应用默认不显示任务栏窗口。启动后将鼠标移动到屏幕最右侧并短暂停留，或点击系统托盘中的 DeepPaper 图标。

## 测试

```bash
npm run typecheck
npm run test:commands
npm run test:database
npm run test:edge
npm run test:ai
npm run test:pdf
npm run test:clipboard
```

- `test:commands`：验证内置指令完整性、危险标记和侧边栏宽度边界。
- `test:database`：验证收藏保留、自定义指令 CRUD、重启持久化和旧设置迁移。
- `test:edge`：验证多屏右侧热区、垂直范围、冷却和重复触发。
- `test:ai`：验证 DeepSeek 空响应、推理内容和自动重试。
- `test:pdf`：验证 PDF 提取、首屏渲染、PPTX 缩略图和文献库迁移。
- `test:clipboard`：在 Electron 环境写入真实 Windows 图片和多文件剪贴板，测试后恢复原内容。

## 构建安装包

```bash
npm run build
npm run package:win
# 在 macOS 上：
npm run package:mac
```

构建产物输出到 `release/`。`better-sqlite3` 是 Electron ABI 原生模块，`postinstall` 会通过 electron-builder 为当前 Electron 版本重建依赖。

## 本地数据与隐私

数据保存在 Electron 的 `userData` 目录：

- Windows：通常为 `%APPDATA%/deeppaper/`
- macOS：`~/Library/Application Support/DeepPaper/`

数据库文件为 `deeppaper.sqlite3`，剪贴板图片位于 `clipboard-media/`。DeepPaper 不会主动上传剪贴板历史；只有用户主动使用 AI 总结、翻译或 PDF 分析时，相应内容才会发送至用户配置的模型服务。

## 平台限制

- Electron 没有统一的跨平台剪贴板变化事件，因此使用低开销轮询并结合系统事件补查。
- Electron 无法可靠获取所有平台的剪贴板来源应用，来源可能显示为“系统剪贴板”。
- 文件剪贴板写回格式在不同系统中不统一；DeepPaper 会可靠写回路径，并提供直接打开功能。
- PPT 预览取决于文件内嵌缩略图或系统缩略图提供器，并非所有文件都能生成预览。
- Windows 安装包若未使用商业代码签名证书，SmartScreen 可能提示“未知发布者”。

## 参与贡献

欢迎提交 Issue 和 Pull Request。请阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 和 [SECURITY.md](SECURITY.md)。

## 许可证

DeepPaper 使用 [MIT License](LICENSE) 开源。
