# agent-soul

**可搬运、零运行时依赖、宿主无关的 AI Agent 灵魂引擎与轻量外壳。**

把长期记忆、可编辑自我认同（`core_blocks`）、内在状态与心境（`affect_state` / `working_mind` / `open_loops`）、分级语料与梗百科 RAG（P2）、LLM 安全刹车代理（`guard-proxy`），以及通用 **MCP Server** 与轻量 **消息外壳（WebUI / OneBot 11 QQ / 统一通道协议）** 打包进一个独立仓库。

- **零 npm 运行时依赖**：仅依赖 Node.js `>= 22.13.0` 内置模块（`node:sqlite`、`node:http`、`node:crypto`、`node:fs`、`node:readline`、`Intl.Segmenter`）。
- **宿主无关**：通过标准 **MCP（stdio JSON-RPC 2.0）** 直接接入 Claude Code、Codex、Cursor、OpenCode、DSH 等任意智能体 Harness，或通过 HTTP API 对接自定义应用。
- **自带轻量外壳**：内置 `channels/core-protocol`、`archive`、`cli-webui`、`onebot-qq`，不绑定任何第三方聊天插件。
- **默认安全与隐私隔离**：主人/群聊/陌生人记忆隔离、`STOP` 硬急停（零上游 LLM 调用）、`countCachedTokens: false` 预算降级、外部语料与个人经历物理隔离、P2 `clapback`/`edgy`/红线分级门禁。

需要由 DeepSeek Harness 统一管理 QQ 入口、私聊记忆和主动联系时，请查看 [DSH 运行插件的构建与交接说明](docs/DSH_RUNTIME.md)。

### 肥鱼的一天 · 主界面与模块面板

[159 插件主界面与复测](docs/RESUME_159.md)沿用 150 的首页、六组导航和双背景。使用 `node scripts/preview_dsh.mjs <新文件的绝对路径.html> --workspace` 生成与插件主入口对应的单文件离线预览。

查看[项目回顾与六组导航](docs/PROJECT_REVIEW.md)和[离线交互练习](docs/COMPANION_PREVIEW.md)。运行插件中的模块面板位于“系统 → 接入检查”。

[158 纠正与遗忘影响预览](docs/RESUME_158.md) · [日记与人物印象](docs/NOTEBOOK.md) · [157 技术交接](docs/RESUME_157.md) · [156 私聊引用、图片和语音](docs/RESUME_156.md) · [155 深层记忆与旧约定复核](docs/RESUME_155.md) · [154 私聊改口与群聊节奏](docs/RESUME_154.md) · [153 功能移植核对](docs/MIGRATION_138_152.md) · [152 群聊授权与分享](docs/RESUME_152.md) · [151 QQ 接入和重启恢复](docs/RESUME_151.md) · [150 背景选择与离线交互说明](docs/COMPANION_PREVIEW.md) · [31 个旧版子页对照](docs/FEATURE_COVERAGE.md) · [五个平台与公开见闻适配](docs/PLATFORM_ADAPTERS.md)

用 `node scripts/preview_companion.mjs <新文件的绝对路径.html>` 生成可编辑的交互练习。日记练习使用独立样例。主界面和独立模块面板均内置两张背景。浏览器只保存内置背景编号，预览不会接管真实记忆、账号或投递。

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
git clone https://github.com/reze661/agent-soul.git
cd agent-soul
npm run init     # 生成 soul.config.json、.env，初始化数据库并导入合成示例语料
npm start        # 启动 core-memoryd(:8731)、guard-proxy(:8791)、state-tick、灵魂控制台(:8780)
npm status       # 查看服务健康状态
```

- **独立可视化控制台**：打开 `http://127.0.0.1:8780`（7 个中文管理页：**总览与安全 / 记忆管理 / 人格认同 / 状态与心境 / 语料与梗库 / 宿主接入 / 备份与调试沙盒**）。
- **DSH 原生插件（推荐优先）**：直接挂载 `packages/adapter-dsh/`，重启 DSH 后在 **「设置 → Agent Soul」** 中打开完整原生中文面板（无需安装 `dsh-fish-soul`）：
  ```bash
  dsh plugin --profile desktop add "/path/to/agent-soul/packages/adapter-dsh"
  ```
- **一键接入其他 Harness（Claude Code / Cursor / Codex / OpenCode / 通用 MCP）**：
  ```bash
  node bin/agent-soul.mjs install claude-code --write   # 自动合并并生成 .bak 备份
  node bin/agent-soul.mjs install cursor --write
  node bin/agent-soul.mjs install opencode --write
  node bin/agent-soul.mjs install codex --dry-run
  ```

运行内置自检（含隐私泄漏扫描 + 全链路隔离冒烟测试）：

```bash
npm run check
```

## 核心能力矩阵

| 模块 | 路径 | 职责 |
|---|---|---|
| **adapter-dsh** | `packages/adapter-dsh/` | **原生 DSH 插件**：零构建 `__ModuleLoader__` 设置页仪表盘（`/api/agent-soul/*` 同源代理）+ 自动上下文注入 + 4 个灵魂工具 |
| **Soul Console** | `packages/channels/cli-webui/` | 独立零依赖中文可视化控制台（7 个管理页 + 调试沙盒 + 一键复制接入配置） |
| **installers** | `packages/shared/installers.mjs` | 一键生成/安全合并 `dsh` / `claude-code` / `cursor` / `codex` / `opencode` / `mcp` 配置 |
| **core-memoryd** | `packages/core-memoryd/` | 长期记忆（BM25 中文分词 + 可选向量 RRF + 衰减 + 隔离）、`core_blocks` 版本/回滚、`affect_state`、`open_loops`、`working_mind`、`expressions`、`intents`、只读 `/p2/hint`、`/p2/stats`、`/p2/import`、`/memories`、`/backups` |
| **guard-proxy** | `packages/guard-proxy/` | OpenAI 兼容反向代理、`STOP` 硬急停（`GET/POST /v1/brain/stop`，0 上游请求）、日 token 预算封顶、`/v1/brain/test` 连通测试、JSON/SSE 透传 |
| **learning-p2** | `packages/learning-p2/` | 隔离的语料管道（`learning_corpus.db`），支持来源溯源、分级门禁（`normal`/`banter`/`clapback`/`edgy`/`knowledge_only`）、红线拦截、A/B 评测与审计 CLI |
| **adapter-mcp** | `packages/adapter-mcp/` | 零依赖 stdio MCP Server（`soul_recall`、`soul_remember`、`soul_core`、`soul_state_hint`、`soul_mind_hint`、`soul_p2_hint`） |
| **channels** | `packages/channels/` | 统一协议 `core-protocol`、`archive`、可选 `onebot-qq`（Token 失败关闭 + 白名单） |

## 文档导航

- [快速上手 (docs/QUICKSTART.md)](docs/QUICKSTART.md) — 安装、配置、接入 MCP 与 OneBot 11 QQ
- [架构与协议 (docs/ARCHITECTURE.md)](docs/ARCHITECTURE.md) — 数据隔离、HTTP/MCP/通道协议、安全刹车与 P2 分级门禁
- [完整交接与维护指南 (docs/HANDOFF.md)](docs/HANDOFF.md) — 模块地图、全部配置项、数据库迁移、新增适配器/通道、排障与路线图
- [可选第三方桥接说明 (docs/FISH_SOUL_BRIDGE.md)](docs/FISH_SOUL_BRIDGE.md) — 如何外部对接 `dsh-fish-soul` 而保持零耦合
- [第三方许可说明 (THIRD_PARTY_NOTICES.md)](THIRD_PARTY_NOTICES.md)

## License

MIT License — see [LICENSE](LICENSE).
