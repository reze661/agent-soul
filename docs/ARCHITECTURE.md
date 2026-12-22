# 架构与协议规范

## 1. 四层数据隔离模型

`agent-soul` 严格拆分为 3 个独立 SQLite 数据库与 1 份运行状态文件，彼此职责清晰、可独立备份与清空：

| 文件 | 归属模块 | 语义与隔离规则 |
|---|---|---|
| `data/memoryd.db` | `core-memoryd` | 单一事实源：自身记忆、证据、核心认同版本（`core_blocks`）、情绪状态（`affect_state`）、游标（`state_tick_cursor`）、`open_loops`、`working_mind`、`expressions`、`intents`、`raw_messages` |
| `data/chat-archive.db` | `channels/archive` | 原始消息归档，并异步镜像至 `core-memoryd` 的 `POST /raw_messages` |
| `data/learning_corpus.db` | `learning-p2` | **外部语料库**，只读接入 `GET /p2/hint`；强制 `is_personal_experience = 0`，绝不写入 `memoryd.db` |
| `data/autonomy-budget-state.json` & `data/STOP` | `guard-proxy` | 日 token 用量账本、主动外发冷却时间戳、本地硬急停哨兵 |

## 2. 记忆隔离与召回流水线

- **可见性过滤**（`packages/core-memoryd/recall.js`）：
  - `owner_ref = 'self'`：自身记忆，全场景可见
  - `owner_ref = ownerId`：当前说话人记忆（`group: true` 时自动排除 `visibility = 'private'`）
  - `about = ownerId AND visibility = 'normal'`：他人提及且非私密
  - 陌生人查询无法读取他人的私有或普通记忆
- **混合召回**：`Intl.Segmenter('zh-CN', { granularity: 'word' })` + BM25 + 可选向量 RRF（未配置向量服务时自动 fail-open）+ 艾宾浩斯衰减（`importance_raw >= 3` 豁免衰减）+ 确定性次级排序键。
- **`core_blocks` 约束**：支持 `values`（默认 `pinned = 1`，禁止自我修改）、`about_master`、`self`、`style` 四块；校验非空、字数上限、原因必填、最小编辑距离 >= 3、每日每块修改上限 2 次，支持无损回滚（`POST /core/:id/revert`）。

## 3. HTTP 接口契约

### `core-memoryd`（默认 `127.0.0.1:8731`）
- `GET /health` · `GET /stats`
- `POST /remember` · `POST /recall` · `POST /forget` · `POST /reinforce`
- `GET /core` · `GET /core/:id` · `POST /core/:id` · `POST /core/:id/revert`
- `GET /state` · `GET /state/hint` · `GET /mind/hint?maxChars=320&maxLoops=3`
- `GET /p2/hint?q=...&mode=both|style|meme&maxChars=420`
- `GET|POST /open_loops` · `GET|PATCH /open_loops/:id` · `POST /open_loops/:id/{close,reopen,touch}`
- `GET|POST /working_mind` · `GET /working_mind/materials`
- `GET|POST /expressions` · `GET /expressions/:id` · `POST /expressions/:id/{use,retire}`
- `GET|POST /intents` · `GET /intents/due` · `POST /intents/:id/{claim,finish}`
- `POST /raw_messages`

### `guard-proxy`（默认 `127.0.0.1:8791`）
- `GET /health` · `GET /v1/brain/stop` · `GET /v1/brain/budget`
- `POST /v1/brain/outbound-gate`（输入 `{ channel, target }` → 检查 `STOP` → 预算降级 → 通道冷却）
- `POST /v1/chat/completions`（OpenAI 兼容，支持非流式与 SSE 流式透传，自动按 `countCachedTokens` 记账）

## 4. MCP 协议契约

`packages/adapter-mcp/server.mjs` 实现零依赖 stdio JSON-RPC 2.0（`protocolVersion: '2025-11-25'`）：
- `soul_recall` — 检索长期记忆（支持 `ownerId` 与 `group` 隔离）
- `soul_remember` — 显式写入记忆
- `soul_core` — 读取四块核心自我认同
- `soul_state_hint` — 读取当前内在状态短提示（<= 60 字）
- `soul_mind_hint` — 读取 `working_mind` 与新鲜 `open_loops`（<= 320 字）
- `soul_p2_hint` — 查询只读风格参考与梗百科（严肃/情绪/隐私/安全场景自动跳过）

## 5. P2 分级语料与安全门禁

`packages/learning-p2/corpus_pipeline.mjs` 实现严格入库分级：
- `normal` / `banter` → `trigger_policy = 'default'`（仅轻松闲聊时可由 `/p2/hint` 召回）
- `clapback`（反击/怼人）→ `trigger_policy = 'sustained_attack_only'`（默认 `/p2/hint` 永不召回）
- `edgy`（擦边/粗俗理解）→ `trigger_policy = 'comprehension_only'` 或 `'private_opt_in'`（默认不主动生成）
- `knowledge_only`（梗百科/转写文本）→ 仅作外部知识参考，绝不当作亲身经历
- `REDLINE_HARD_RE` / 隐私 / 强广告链接 / 水贴 → `rejected`（`trigger_policy = 'blocked'`）

`/p2/hint` 额外包含 4 类严肃场景自动避让（`emotion`、`privacy`、`safety`、`boundary`），并在内存中按 `mtimeMs + size` 缓存索引（冷启动外毫秒级响应）。

## 6. 统一通道协议（`InboundEvent -> OutboundAction`）

任何新通道只需构造 `InboundEvent` 调用 `SoulOrchestrator.handle(ev)`：

```js
const out = await orchestrator.handle({
  channel: 'discord',
  channelId: 'discord:12345',
  userId: 'discord:67890',
  who: 'Alice',
  isGroup: true,
  text: '你好',
})
// out: { ok, reply, mode, context, details, latencyMs }
```

`mode` 取值：`llm` | `degraded` | `stopped` | `offline_preview` | `error`。

## 7. 安全刹车与恢复保证

1. **硬急停优先于一切**：先查 `STOP` 文件，再检查入站整句口令；命中立即返回静态提示，**0 上游请求**。
2. **缓存 Token 口径**：默认 `countCachedTokens: false`，仅累计 `max(0, prompt - cached) + completion` 作为有效用量。
3. **单调游标防漏消息**：`state_tick.mjs` 使用 `state_tick_cursor.last_raw_id` 严格按 `raw_messages.id` 增量消费，解决乱序/延迟写入漏读问题。
4. **可验证备份**：`backup.mjs` 使用只读连接执行 `VACUUM INTO`，对每个快照校验 `PRAGMA integrity_check = ok` 与 SHA-256，并在临时目录执行一次真实恢复校验后按 `keep` 策略轮转旧备份。
