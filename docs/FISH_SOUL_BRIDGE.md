# 可选桥接指南：外部对接 `dsh-fish-soul`

`agent-soul` **不包含、不拷贝、也不依赖** `dsh-fish-soul`（MIT）。

## 为什么要拆开？

在早期实践中，真正驱动长期记忆、自我认同、状态心境、P2 分级风格与安全刹车的能力都在 `core-memoryd`、`guard-proxy`、`learning-p2` 与薄适配器中；第三方聊天插件主要提供的是 **聊天外壳**（OneBot/WebSocket 收发、群聊策略、前端 UI）。将其强绑定到项目里会带来：

1. 无法迁移到 Claude Code / Codex / Cursor / OpenCode 等非 DSH 宿主；
2. 需要随上游版本反复维护大量 UI/胶水代码与本地补丁；
3. 增加无关体积与升级风险。

因此 `agent-soul` 内置了自己的轻量外壳（`packages/channels/`），同时通过本指南保留与 `dsh-fish-soul` 共存的选项。

## 外部共存方式（零耦合）

如果你正在桌面端使用 DSH 与 `dsh-fish-soul`：

1. 正常启动 `agent-soul` 的核心服务（可将 `soul.config.json` 中的 `channels.webUi.enabled` / `channels.onebot.enabled` 设为 `false`，避免端口/QQ 消息重复接管）。
2. 在 DSH 中加载 `packages/adapter-dsh/`（环境变量指向 `SOUL_MEMORYD_URL=http://127.0.0.1:8731` 与目标 `SOUL_DSH_PRESET`）。
3. 将 DSH 模型请求 Base URL 指向 `http://127.0.0.1:8791/v1` 以经过 `guard-proxy` 急停与预算记账。
4. 消息归档继续由宿主或 `channels/archive` 单独写入，并经 `POST /raw_messages` 镜像给 `state-tick`。

> 升级建议：在稳定观察窗口期内不要随意跨小版本升级第三方宿主插件；确认有具体修复需求（例如中文分段、安全加固、重连修复）且已备份后再单独验证升级。
