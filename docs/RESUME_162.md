# 162 · 主界面双密钥单条纠正确认

162 在 161 安全写入内核基础上，将单条人工纠正确认流程接入《肥鱼的一天》完整主界面与设置页。默认配置仍关闭纠正写入，离线演示始终保持只读。

## 实现范围

- **状态协议保持 `161` 并新增 `notebookConfirm`**：`packages/dsh-plugin/runtime.mjs` 仅在配置开启 `notebook.allowCorrections`、持有有效主人写入租约且提供独立 `AGENT_SOUL_CORRECTION_KEY` 时同时公布 `notebookApply` 与 `notebookConfirm`。旧版 157 或缺少 `notebookConfirm` 的 161 宿主在页面中保持只读草稿模式。
- **草稿哈希绑定与 120 秒单次票据**：`POST /api/agent-soul-runtime/notebook/correction` 在可写手动复核时接收 `draftHash`（SHA-256 十六进制）并签发 32 字节随机一次性 `ticket`；普通读取和 5 秒后台轮询不签发、不续期、不替换票据。`POST /api/agent-soul-runtime/notebook/correction/apply` 严格校验八字段（`confirmed`、`correctionKey`、`digest`、`key`、`ref`、`replacement`、`revision`、`ticket`）、双密钥、精确 UTF-8 文本哈希、4 KiB 上限、120 秒有效期、时钟回拨、急停、来源及租约状态，并发重放仅一次成功。
- **主界面双步确认与展示**：`packages/dsh-plugin/client.js` 兼容 `148 / 157 / 161` 状态版本并门禁 `writable()`；`packages/companion-ui/workspace.mjs` 随可写状态更新提示；`packages/companion-ui/notebook.mjs` 与 `notebook.css` 新增原话/新说法并排核对、独立纠正密钥框、最终勾选和覆盖层展示（标记“人工纠正 · 待核实”并支持本地搜索）。编辑草稿、取消任一复核勾选、失去 `notebookConfirm` 权限、锁定、隐藏、90 秒超时或提交异常都会清空票据与密钥；错误或超时锁定后需重新解锁核实，不自动重试。每条原话仅可提交一次纠正，原话保留，页面仍不开放遗忘提交。

## 验收命令

在源码根目录执行，构建使用系统 `tar` 与仓库外全新绝对目录。所有测试均使用隔离临时目录与虚构数据，不读取真实账号、聊天库或生产配置。

```sh
npm run check
node --no-warnings scripts/onebot_ws_test.mjs
node scripts/preview_dsh.mjs <完整首页绝对路径> --workspace
node scripts/workspace_ui_test.cjs <完整首页绝对路径> <Chromium> <截图目录>
node scripts/build_dsh.mjs <新构建目录>
node --no-warnings scripts/plugin_test.mjs <新构建目录>/dsh-agent-soul-1.2.0-dev.162.tgz
node --no-warnings scripts/dsh_host_test.cjs <新构建目录>/package <隔离宿主目录> <Chromium>
```

## 边界说明

- 离线演示（`preview_dsh.mjs --workspace`）固定模拟 `notebookApply: false` 与 `notebookConfirm: false`，页面不渲染确认框、密钥框或提交按钮。
- 日常运行配置、真实 QQ 通道与生产库未改动。任何真实环境启用前仍需独立评估备份、停写、迁移与回退流程。
