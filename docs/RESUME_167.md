# 167 · 表达候选审核内核

本版延续 166 的默认边界，先把“学到的说法”从候选保存推进到可审计的审核状态机。没有接入真实 QQ、真实资料库、真实模型或日常 138，也没有让已审核表达自动改变回复。

## 已完成

- `expressions` 继续保存原话、适用场景、含义、例句、来源消息和来源会话。
- 新增 `expression_reviews` 审核历史表。每次审核保留状态变化、审核者、备注和来源快照。
- 候选只能通过显式审核进入 `active`。`reject` 将候选置为 `rejected`，`retire` 只能撤销已采纳表达。
- `/expressions/:id/use` 现在只允许 `active`，候选、拒绝和撤销状态不会增加使用次数。
- 采纳前重新读取来源消息，并检查消息属于主人 OneBot 私聊、不是机器人发送、会话一致且原话仍是连续片段。来源缺失或被改写时拒绝采纳。
- 主人整条来源被撤回或遗忘时，表达和审核历史一起清除。
- 新增 `scripts/expression_review_test.mjs`，覆盖候选隔离、来源证明、采纳、拒绝、撤销、幂等、使用门禁和审核快照。

## 接口

```text
GET  /expressions?status=candidate
POST /expressions/:id/review  { action: approve | reject | retire, reviewer, note }
GET  /expressions/:id/reviews
POST /expressions/:id/use
```

审核接口是本地维护接口，当前 core-memoryd 的访问边界仍由宿主进程和本机回环部署保证。页面上的“学到的说法”候选浏览与双密钥复核还没有接入，这留到下一版界面工作。

## 验证

- `scripts/expression_review_test.mjs` 通过。
- `scripts/owner_writer_test.mjs` 通过，确认反思候选和整条来源撤回仍保持原有行为。
- `scripts/owner_recovery_test.mjs` 通过。

本版参考了 [MaiBot expression learner](https://github.com/Mai-with-u/MaiBot/blob/main/src/learners/expression_learner.py) 和 [dsh-fish-soul](https://github.com/Britneycode/dsh-fish-soul)。只采用来源证据和候选审核的设计思路，未复制 GPL-3.0 或其他项目代码。
