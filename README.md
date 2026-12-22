# agent-soul

**可搬运、零运行时依赖、宿主无关的 AI Agent 灵魂引擎与轻量外壳。**

把长期记忆、可编辑自我认同（`core_blocks`）、内在状态与心境（`affect_state` / `working_mind` / `open_loops`）、分级语料与梗百科 RAG（P2）、LLM 安全刹车代理（`guard-proxy`），以及通用 **MCP Server** 与轻量 **消息外壳（WebUI / OneBot 11 QQ / 统一通道协议）** 打包进一个独立仓库。

- **零 npm 运行时依赖**：仅依赖 Node.js `>= 22.13.0` 内置模块（`node:sqlite`、`node:http`、`node:crypto`、`node:fs`、`node:readline`、`Intl.Segmenter`）。
- **宿主无关**：通过标准 **MCP（stdio JSON-RPC 2.0）** 直接接入 Claude Code、Codex、Cursor、OpenCode、DSH 等任意智能体 Harness，或通过 HTTP API 对接自定义应用。
- **自带轻量外壳**：内置 `channels/core-protocol`、`archive`、`cli-webui`、`onebot-qq`，不绑定任何第三方聊天插件。
- **默认安全与隐私隔离**：主人/群聊/陌生人记忆隔离、`STOP` 硬急停（零上游 LLM 调用）、`countCachedTokens: false` 预算降级、外部语料与个人经历物理隔离、P2 `clapback`/`edgy`/红线分级门禁。

## 架构概览

```mermaid
flowchart LR
  subgraph Harnesses["任意智能体 Harness"]
    MCPHost["Claude Code / Codex / Cursor / OpenCode"]
    DSH["DSH (可选 adapter-dsh)"]
  end

  subgraph Channels["内置轻量外壳 (packages/channels)"]
    WebUI["cli-webui :8780"]
    OneBot["onebot-qq :8800"]
    Proto["core-protocol Orchestrator"]
    Archive["archive (chat-archive.db)"]
    WebUI --> Proto
    OneBot --> Proto
    Proto --> Archive
  end

  subgraph Core["灵魂核心 (零宿主依赖)"]
    Mem["core-memoryd :8731\n(memoryd.db)"]
    Guard["guard-proxy :8791\n(STOP / Budget / SSE)"]
    Tick["state-tick\n(id 游标)"]
    P2["learning-p2\n(learning_corpus.db 只读)"]
    Tick --> Mem
    P2 --> Mem
  end

  MCPHost -->|stdio JSON-RPC| MCP["adapter-mcp"]
  MCP -->|HTTP| Mem
  DSH -->|HTTP| Mem
  Proto -->|HTTP| Mem
  Proto -->|OpenAI-compatible| Guard
  Guard -->|Upstream API| LLM["任意 OpenAI 兼容 LLM"]
```

## 5 分钟上手

```bash
node --version   # 需要 >= 22.13.0（推荐 24.x）
npm run init     # 生成 soul.config.json、.env，初始化数据库并导入合成示例语料
npm start        # 启动 core-memoryd(:8731)、guard-proxy(:8791)、state-tick、cli-webui(:8780)
npm status       # 查看服务健康状态
```

打开 `http://127.0.0.1:8780` 即可对话并实时查看状态、记忆、心境与 P2 命中详情（未填写 API Key 时会自动进入 `offline_preview` 演示模式）。

运行内置自检（含隐私泄漏扫描 + 全链路隔离冒烟测试）：

```bash
npm run check
```

## 核心能力矩阵

| 模块 | 路径 | 职责 |
|---|---|---|
| **core-memoryd** | `packages/core-memoryd/` | 长期记忆（BM25 中文分词 + 可选向量 RRF + 艾宾浩斯衰减）、`owner`/`group`/`stranger` 隔离、`core_blocks` 版本/回滚、`affect_state`、`open_loops`、`working_mind`、`expressions`、`intents`、只读 `GET /p2/hint` |
| **guard-proxy** | `packages/guard-proxy/` | OpenAI 兼容反向代理、`STOP` 文件/入站口令硬急停（0 上游请求）、日 token 预算封顶（支持扣除缓存 token、`degrade`/`block`）、主动外发冷却闸、JSON/SSE 透传 |
| **learning-p2** | `packages/learning-p2/` | 隔离的语料管道（`learning_corpus.db`），支持来源溯源、去重、`normal`/`banter`/`clapback`/`edgy`/`knowledge_only` 分级门禁、红线拦截、A/B 评测与审计 CLI |
| **adapter-mcp** | `packages/adapter-mcp/` | 零依赖 stdio MCP Server（`soul_recall`、`soul_remember`、`soul_core`、`soul_state_hint`、`soul_mind_hint`、`soul_p2_hint`） |
| **adapter-dsh** | `packages/adapter-dsh/` | 可选的薄 DSH 插件适配器，仅通过 HTTP 连接 `core-memoryd` |
| **channels** | `packages/channels/` | 自有轻量外壳：`core-protocol`、`archive`、`cli-webui`、`onebot-qq`（Token 失败关闭 + 白名单） |
| **backup** | `packages/core-memoryd/backup.mjs` | `VACUUM INTO` 在线一致快照 + SHA-256 清单 + 自动恢复校验与轮转保留 |

## 文档导航

- [快速上手 (docs/QUICKSTART.md)](docs/QUICKSTART.md) — 安装、配置、接入 MCP 与 OneBot 11 QQ
- [架构与协议 (docs/ARCHITECTURE.md)](docs/ARCHITECTURE.md) — 数据隔离、HTTP/MCP/通道协议、安全刹车与 P2 分级门禁
- [完整交接与维护指南 (docs/HANDOFF.md)](docs/HANDOFF.md) — 模块地图、全部配置项、数据库迁移、新增适配器/通道、排障与路线图
- [可选第三方桥接说明 (docs/FISH_SOUL_BRIDGE.md)](docs/FISH_SOUL_BRIDGE.md) — 如何外部对接 `dsh-fish-soul` 而保持零耦合
- [第三方许可说明 (THIRD_PARTY_NOTICES.md)](THIRD_PARTY_NOTICES.md)

## License

MIT License — see [LICENSE](LICENSE).
