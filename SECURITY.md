# 安全政策

## 报告安全问题

请不要在公开 Issue 中披露尚未修复的安全漏洞。请通过 GitHub 的私密漏洞报告功能（Security → Report a vulnerability）提交复现步骤、影响范围和建议修复方案。

## 数据与凭据

DeepPaper 的剪贴板历史、图片、自定义指令和设置默认保存在本机。API Key 使用 Electron `safeStorage` 调用操作系统凭据能力加密，项目不会将密钥写入源码或日志。

只有用户主动使用 AI 总结、翻译或 PDF 文献分析时，对应内容才会发送到用户自行配置的 OpenAI Chat Completions 兼容服务。

## 安装包说明

自行构建或第三方分发的安装包不代表项目维护者背书。正式发布的 Windows 安装包如果未配置商业代码签名，Windows SmartScreen 可能显示“未知发布者”。
