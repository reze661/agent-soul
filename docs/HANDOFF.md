# 项目总览与长期维护交接手册（HANDOFF）

接手运行插件和日记界面时，请先看 [153 移植核对](MIGRATION_138_152.md)、[152 技术交接](RESUME_152.md) 和 [DSH 运行与迁移说明](DSH_RUNTIME.md)。本手册保留通用 CLI、独立服务和旧适配器的维护资料。

## 1. 设计原则与边界

1. **零运行时依赖**：只用 Node.js `>= 22.13.0` 内置 API，不引入 `node_modules` 与原生编译包。
2. **核心与外壳解耦**：`core-memoryd`、`guard-proxy`、`learning-p2` 绝不 `import` 任何通道或宿主代码；所有集成均通过 HTTP 或 stdio MCP 完成。
3. **隐私与开源分离**：仓库内零个人账号、路径、密钥、聊天记录与数据库文件；一切运行态均写入 `data/`、`backups/`、`.env`、`soul.config.json`（均在 `.gitignore` 中）。
4. **外部知识 ≠ 亲身经历**：`learning_corpus.db` 独立只读，默认不召回 `clapback` 与 `edgy`。

## 2. 目录与模块地图

```text
agent-soul/
├── bin/agent-soul.mjs                   # 统一 CLI：init/start/stop/status/backup/audit/install/mcp/test
├── packages/
│   ├── shared/
│   │   ├── config.mjs                   # 统一配置加载（自动去 UTF-8 BOM + .env + env 覆盖）
│   │   └── installers.mjs               # Harness 配置生成与安全合并器（支持 .bak 备份）
│   ├── core-memoryd/
│   │   ├── schema.mjs                   # memoryd.db 全量表结构与默认种子
│   │   ├── server.mjs                   # HTTP API (:8731)
│   │   ├── segment.js                   # 中文 Intl.Segmenter 分词 + BM25（MIT）
│   │   ├── recall.js                    # 混合召回（BM25 + 可选向量 RRF + 衰减 + 隔离）
│   │   ├── core.js                      # 可编辑 core_blocks 版本控制与回滚
│   │   ├── state_hint.js                # 内在状态短提示（<= 60 字，支持 disableFakeSleep）
│   │   ├── mind.mjs                     # open_loops / working_mind / expressions + /mind/hint
│   │   ├── intents.js                   # 意图队列 claim/finish 状态机
│   │   ├── p2_style.mjs                 # 只读 learning_corpus.db mtime 缓存索引 + 严肃门禁
│   │   ├── state_tick.mjs               # 单调 raw_messages.id 游标状态推进器
│   │   ├── embedder.js                  # 可选 OpenAI 兼容向量客户端（fail-open）
│   │   ├── llm.mjs                      # 可选 OpenAI 兼容对话客户端
│   │   └── backup.mjs                   # VACUUM INTO + SHA-256 + 临时恢复校验
│   ├── guard-proxy/
│   │   ├── server.mjs                   # OpenAI 兼容反向代理 (:8791)，JSON + SSE
│   │   ├── budget.mjs                   # 日预算账本（扣除 cached tokens）与通道冷却
│   │   └── stop.mjs                     # STOP 文件哨兵与入站精确口令检测
│   ├── learning-p2/
│   │   ├── corpus_pipeline.mjs          # 语料库建表、v1->v1.1 迁移、分级门禁、去重、抄袭检测
│   │   ├── corpus_cli.mjs               # --stats / --audit / --import-jsonl / --import-envoy / --export
│   │   ├── eval_style_ab.mjs            # 风格 A/B 对比评测脚本
│   │   └── fixtures/synthetic_seed.json # 脱敏合成示例语料（CC0-1.0）
│   ├── adapter-mcp/server.mjs           # 通用 stdio MCP Server（JSON-RPC 2.0）
│   ├── adapter-dsh/                     # 原生 DSH 插件（含中文设置页仪表盘 + 4 工具 + 自动注入）
│   │   ├── package.json                 # dsh.bundle.patch + dsh.client
│   │   ├── cordis.patch.yml
│   │   ├── toolkit.mjs                  # defineTool 兜底与 JSON Schema 转换
│   │   ├── api-client.js                # core-memoryd / guard-proxy HTTP 客户端
│   │   ├── inject.js                    # 同步缓存 + 异步预取
│   │   ├── index.js                     # 宿主端入口 + 同源 /api/agent-soul/* 代理
│   │   └── client.js                    # 零构建 __ModuleLoader__ 设置页 UI
│   └── channels/                        # 自有轻量外壳
│       ├── archive/index.mjs            # 独立 SQLite 消息归档 + 镜像 /raw_messages
│       ├── core-protocol/index.mjs      # InboundEvent -> OutboundAction 统一编排器
│       ├── cli-webui/
│       │   ├── server.mjs               # 独立控制台 HTTP 服务 (:8780)
│       │   └── ui.mjs                   # 7 页中文可视化灵魂控制台（含调试沙盒）
│       └── onebot-qq/server.mjs         # 通用 OneBot 11 HTTP 适配器 (:8800)
├── scripts/
│   ├── privacy_check.mjs                # 隐私/密钥/误提交文件扫描器
│   └── smoke_test.mjs                   # 隔离临时目录端到端冒烟测试
├── docs/                                # QUICKSTART / ARCHITECTURE / HANDOFF / FISH_SOUL_BRIDGE
├── soul.config.example.json
├── .env.example
├── LICENSE
└── THIRD_PARTY_NOTICES.md
```

## 3. 完整配置与环境变量对照

| 配置项（`soul.config.json`） | 环境变量覆盖 | 默认值 | 说明 |
|---|---|---|---|
| `dataDir` | `SOUL_HOME` | `./data` | 运行态数据根目录（测试时可指向临时目录实现完全隔离） |
| `ports.memoryd` | `SOUL_MEMORYD_PORT` / `MEMORYD_PORT` | `8731` | 记忆核心服务端口 |
| `ports.guardProxy` | `SOUL_GUARD_PORT` / `GUARD_PROXY_PORT` | `8791` | 安全代理端口 |
| `ports.webUi` | `SOUL_WEBUI_PORT` | `8780` | 本地 WebUI 端口 |
| `ports.onebot` | `SOUL_ONEBOT_PORT` | `8800` | OneBot 11 适配器端口 |
| `llm.baseURL` / `model` | `LLM_BASE_URL` / `LLM_MODEL` | `""` | 上游 OpenAI 兼容端点与模型名 |
| `llm.apiKeyEnv` | `LLM_API_KEY` | `LLM_API_KEY` | 存放 API Key 的环境变量名 |
| `embedding.enabled` / `baseURL` | `EMBEDDING_BASE_URL` / `EMBEDDING_MODEL` | `false` | 启用后自动激活混合 RRF；失败自动回退 BM25 |
| `guard.dailyTokenCap` | — | `2000000` | 日有效 token 上限 |
| `guard.countCachedTokens` | — | `false` | 建议保持 `false`（不把缓存命中 token 算作消耗） |
| `guard.overLimit` | `GUARD_PROXY_OVER_LIMIT` | `degrade` | `degrade`（剥离 tools 降级回复）或 `block`（返回 429） |
| `p2.enabled` / `maxChars` | `P2_STYLE_ENABLED` / `P2_CORPUS_DB` | `true` / `420` | 控制只读 P2 注入与字符预算 |
| `channels.onebot.enabled` | — | `false` | 是否随 `npm start` 启动 OneBot 适配器 |
| `channels.onebot.tokenEnv` | `ONEBOT_ADAPTER_TOKEN` | 必填（若启用） | 入站鉴权令牌，缺省 fail-closed |
| — | `SOUL_MEMORYD_URL` / `SOUL_GUARD_URL` | `http://127.0.0.1:8731` / `:8791` | MCP / DSH / 通道客户端覆盖地址 |
| — | `SOUL_DSH_PRESET` | `default` | `adapter-dsh` 仅挂载到指定 preset |

## 4. 如何升级与维护

### 4.1 修改数据库 Schema
1. 先跑 `npm run backup` 生成可验证快照。
2. 在 `packages/core-memoryd/schema.mjs` 使用幂等 `CREATE TABLE IF NOT EXISTS` 或 `PRAGMA table_info` + `ALTER TABLE ADD COLUMN`（参考 `packages/learning-p2/corpus_pipeline.mjs` 的 v1→v1.1 迁移写法）。
3. 更新 `scripts/smoke_test.mjs` 断言并运行 `npm run check`。

### 4.2 新增一个智能体 Harness 适配器
- **优先方案**：如果宿主支持 MCP，直接复用 `packages/adapter-mcp/server.mjs`，零代码接入。
- **原生插件方案**：新建 `packages/adapter-<harness>/`，只通过 HTTP 调 `core-memoryd` 与 `guard-proxy`（参考 `packages/adapter-dsh/` 的 `client.js` + `inject.js` 预取缓存模式，注意在 `no_hit`/严肃跳过时清空旧 P2 缓存）。

### 4.3 新增一个消息通道外壳
1. 新建 `packages/channels/<channel>/server.mjs`。
2. 完成平台鉴权（必须 fail-closed）→ 消息去重 → 文本提取 → 调用 `new SoulOrchestrator(cfg).handle(InboundEvent)`。
3. 在 `bin/agent-soul.mjs` 的 `start` 分支按配置开关启动即可。

## 5. 常见故障排查

| 现象 | 原因 | 排查/修复 |
|---|---|---|
| `npm run init` 报 `node:sqlite` 不存在 | Node 版本过低 | 升级至 Node.js `>= 22.13.0`（推荐 24.x） |
| WebUI 回复显示 `offline_preview` | 未设置 LLM 环境变量 | 在 `.env` 填入 `LLM_BASE_URL`、`LLM_MODEL`、`LLM_API_KEY` 后重启 |
| 回复被拦截且提示 `Emergency stop is active` | `data/STOP` 存在 | 查看 `data/STOP` 内容，人工确认安全后删除该文件 |
| OneBot 上报返回 `403` / `401` | 未配置或令牌不匹配 | 核对 `.env` 中 `ONEBOT_ADAPTER_TOKEN` 与上报端 Header |
| `GET /p2/hint` 返回 `skipped: corpus_missing` | 未初始化语料库 | 执行 `npm run init` 或检查 `P2_CORPUS_DB` 路径 |
| 记忆召回为空 | `ownerId` 不一致或误开 `group: true` | `POST /recall` 时传入与 `/remember` 一致的 `ownerId` |

## 6. 已知限制与 v2 路线图

- **已知限制**：
  - `state_tick.mjs` 默认仅基于规则更新 `affect_state`（无 LLM 开销），`working_mind` 更新与周期性反思摘要需外部调度或后续脚本调用 `POST /working_mind`。
  - `core-memoryd` 默认仅监听 `127.0.0.1`（无内建 HTTP Auth）；**严禁直接将 `8731` 暴露到公网**。
  - `packages/channels/cli-webui` 为轻量化单页界面，暂不支持语音/图片附件与流式打字机效果。
  - `packages/channels/onebot-qq` 当前实现纯文本消息处理，图片/语音多模态预处理留待 v2 插件化扩展。
- **v2 建议方向**：
  1. 增加可选的 `mind-worker`（定时汇总 `working_mind/materials` → 生成新版心境、提炼 `open_loops`、衰减陈旧未决项）。
  2. 为 `cli-webui` 增加 SSE 流式回复、记忆列表管理/遗忘 UI、P2 语料导入面板。
  3. 扩展 `channels/`：Discord、Telegram、飞书/钉钉 webhook 适配器。
  4. 为 `core-memoryd` 增加可选 API Token（支持局域网/容器多机部署）。
  5. 增加向量索引后台回填任务，支持大规模长期记忆的增量 embedding。

## 7. 发布前检查清单

- [ ] `npm run check` 全绿（`privacy_check.mjs` 0 命中 + `smoke_test.mjs` 全通过）
- [ ] `git status` 未包含 `data/`、`backups/`、`.env`、`soul.config.json`、`*.db`、`*.log`
- [ ] 新增第三方代码已在 `THIRD_PARTY_NOTICES.md` 记录协议与来源
