# 快速上手（5 分钟跑通）

## 1. 环境要求

- **Node.js `>= 22.13.0`**（推荐 Node 24，需原生支持 `node:sqlite` 与 `Intl.Segmenter`）。
- 无需 `npm install`（零运行时依赖）。

## 2. 初始化与启动

```bash
npm run init
npm start
```

`npm run init` 会自动完成：
1. 复制 `soul.config.example.json` → `soul.config.json`（已被 `.gitignore` 忽略）
2. 复制 `.env.example` → `.env`（已被 `.gitignore` 忽略）
3. 创建 `data/`、`data/logs/`、`backups/` 并初始化 `memoryd.db` 默认 `core_blocks` 与初始 `affect_state`
4. 向 `data/learning_corpus.db` 幂等导入合成演示语料 `packages/learning-p2/fixtures/synthetic_seed.json`（包含 `accepted_style`、`clapback` 门禁样例、`knowledge_only` 梗词条与 `rejected` 垃圾样例）

> 启动后打开 `http://127.0.0.1:8780` 即可使用内置 WebUI。即使尚未填入 LLM API Key，也能在 `offline_preview` 模式下验证记忆召回、状态、心境与 P2 命中效果。

## 3. 配置 LLM（与可选 Embedding）

编辑 `.env`（切勿提交到 Git）：

```env
LLM_BASE_URL=https://api.openai.com/v1
LLM_MODEL=gpt-4o-mini
LLM_API_KEY=your-key-here

# 可选：向量召回（不填则自动回退到纯中文分词 BM25，fail-open）
# EMBEDDING_BASE_URL=https://api.openai.com/v1
# EMBEDDING_MODEL=text-embedding-3-small
# EMBEDDING_API_KEY=your-key-here
```

重启服务使新配置生效：

```bash
npm stop
npm start
```

## 4. 接入 DSH 与其他 Harness

### DSH 原生插件（推荐优先，含可视化设置面板）

确保 `core-memoryd` 与 `guard-proxy` 正在运行（`npm start` 已启动），然后执行：

```bash
dsh plugin --profile desktop add "/path/to/agent-soul/packages/adapter-dsh"
```

重启 DSH 后，在 **「设置 → Agent Soul」** 中即可直接使用原生中文控制台（总览 / 记忆 / 人格 / 状态与心境 / P2 语料 / 接入与备份），且不依赖 `dsh-fish-soul`。

### 一键接入 Claude Code / Cursor / OpenCode / Codex / 通用 MCP

```bash
node --no-warnings bin/agent-soul.mjs install claude-code --write   # 自动合并并保留 .bak 备份
node --no-warnings bin/agent-soul.mjs install cursor --write
node --no-warnings bin/agent-soul.mjs install opencode --write
node --no-warnings bin/agent-soul.mjs install codex --dry-run
```

也可在控制台 `http://127.0.0.1:8780` 的「宿主接入」页直接一键复制对应配置。

暴露的 6 个 MCP 工具：`soul_recall`、`soul_remember`、`soul_core`、`soul_state_hint`、`soul_mind_hint`、`soul_p2_hint`。

> Windows 路径请将 `/path/to/agent-soul` 替换为实际绝对路径（JSON 中使用 `\\` 或 `/`）。

## 5. 可选：接入 OneBot 11 QQ（NapCat / Lagrange / LLOneBot）

1. 在 `.env` 中设置强随机令牌与发送端地址：
   ```env
   ONEBOT_ADAPTER_TOKEN=replace-with-long-random-secret
   ONEBOT_SEND_URL=http://127.0.0.1:3000
   ```
2. 在 `soul.config.json` 中启用并配置白名单（默认空数组；建议生产环境显式填允许的用户/群号）：
   ```json
   "channels": {
     "onebot": {
       "enabled": true,
       "host": "127.0.0.1",
       "allowedPrivateUsers": ["123456789"],
       "allowedGroups": ["987654321"]
     }
   }
   ```
3. 将 OneBot 实现的 HTTP 上报 URL 指向 `http://127.0.0.1:8800/onebot/event`，并带上 `Authorization: Bearer <ONEBOT_ADAPTER_TOKEN>` 或 `X-Adapter-Token`。未配置或令牌不匹配时适配器严格 **fail-closed**（返回 `403`/`401`）。

## 6. 常用运维命令

| 命令 | 说明 |
|---|---|
| `npm status` | 检查 4 个服务端口健康 JSON |
| `npm run backup` | 在线一致快照备份 SQLite DB + SHA-256 校验 + 临时目录恢复演练 |
| `node bin/agent-soul.mjs audit` | 审计 P2 语料库来源完整性、敏感分级门禁与红线拦截 |
| `npm run check` | 运行隐私泄漏扫描 + 隔离端到端冒烟测试 |
| `npm stop` | 向 `data/pids.json` 中记录的后台进程发送停止信号 |

## 7. 紧急急停与恢复

- **触发**：在聊天中发送 `STOP` / `急停` / `紧急停止`（精确归一化匹配），或手动创建 `data/STOP` 文件。
- **效果**：`guard-proxy` 毫秒级熔断，**不调用上游 LLM**，主动外发闸 `outbound-gate` 同步拒绝。
- **恢复**：只能由人工确认安全后删除 `data/STOP` 文件（不暴露远程解除接口）。
