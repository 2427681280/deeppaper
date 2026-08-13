# 参与贡献

感谢你关注 DeepPaper。欢迎提交问题报告、功能建议、文档改进和代码贡献。

## 开发流程

1. Fork 仓库并从 `main` 创建功能分支。
2. 使用 Node.js 20+ 和 pnpm 安装依赖：`pnpm install --frozen-lockfile`。
3. 完成修改并为新增行为补充回归测试。
4. 至少执行 `npm run typecheck` 和与修改相关的测试。
5. 提交 Pull Request，说明修改目的、用户影响和验证方式。

## 常用检查

```bash
npm run typecheck
npm run test:commands
npm run test:database
npm run test:edge
npm run test:ai
npm run test:pdf
```

`test:clipboard` 会临时写入系统剪贴板，并在结束后恢复原内容；建议在 Windows 开发机上运行。

## 安全与隐私

- 不要提交 API Key、访问令牌、数据库、用户剪贴板内容或本机路径。
- 不要重新引入常驻剪贴板辅助 EXE。DeepPaper 使用 Electron 内部轮询。
- 永久删除功能只能清理 DeepPaper 自己的媒体目录，不得删除用户原始文件。
- 数据库结构修改必须提供向后兼容的迁移逻辑。
