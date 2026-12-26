# 173 · 让问题改变看法

[172](RESUME_172.md) 让小鱼从没有预设题目的材料里留下一个问题。173 给这个问题加上一段后来出现的新材料，交给显式的复核会话选择继续、暂缓、放弃或改写。

**仍是隔离研究实验。** 所有记录都是虚构的。复核接口没有内置模型、网络、工具执行、QQ、常驻进程或自动重试。插件仍为 dev.168，状态协议 161，日常 138 未接触。

## 四种选择

旧问题和原来的引用会保留。新材料只有在同一空间里、通过来源指纹核验后，才能生成一次复核票据。

| 选择 | 保存什么 | 新材料再次出现时 |
| --- | --- | --- |
| continue | 旧问题继续有效，记录本次复核和新引用 | 可以再次复核 |
| hold | 暂时保留旧问题，记录本次复核和新引用 | 可以再次复核 |
| abandon | 旧问题标记放弃，原历史仍可查看 | 不会自动复活 |
| rewrite | 旧问题标记为 superseded，创建新的问题根并复制核验后的证据链 | 只复核新问题 |

无法判断时，规则要求选择 hold。较晚出现的材料不会因为时间顺序就自动推翻旧问题。复核会把原材料标为 \`original\`，新增材料标为 \`new\`，至少要引用一条 \`new\` 原文。

## 运行

使用 Node.js 22.13 或更高版本。

\`\`\`sh
node --no-warnings scripts/autonomy_review_test.mjs
npm run demo:review
\`\`\`

调用方需要先显式开启 172 的提问能力，再开启复核预算。

\`\`\`js
space.setInquiry({enabled:true,limit:1}, now)
space.setReview({enabled:true,limit:2}, now)

const tick = space.wake(clock.nextAt, clock.generation)
if (tick.status === 'inquiry-review-ready') {
  const result = await space.reviewOnce(space, propose, now, {timeoutMs:30_000})
}
\`\`\`

\`propose(request, signal)\` 会收到旧问题、旧引用以及带编号的原始记录。复核响应只能是以下四种结构之一。

\`\`\`json
{"decision":"continue","citations":[{"n":3,"quote":"第二天同一面北墙的石阶最后才干"}]}
\`\`\`

改写时多一个 \`question\` 字段。所有引用都会逐条核对编号、连续原文、来源指纹和 \`new\` 阶段。直接照抄材料、缺少新引用、额外动作字段、重复问题和格式错误都会被拒绝。

## 状态与撤回

- 复核有独立预算和 120 秒票据。失败、超时、静默和格式错误都会消耗一次机会，不会自动重试。
- 新的当下材料会取消尚未完成的复核，迟到结果返回 \`stale\`。同一时刻两个连接只能有一个领取者。
- 复核绑定原问题的全部上下文，包含没有被模型引用的记录。任意来源撤回、过期或修订越界，旧问题与复核链一起失效。
- 放弃是持久状态。停钟、重启或再来一条材料都不会自动把它改回可复核。
- 改写不会删除旧问题。旧问题显示为 \`superseded\`，新问题有自己的编号和证据链。
- 复核接口复用 172 的合成空间。172 的数据库在调用 \`setReview\` 时会按需创建复核表，不需要迁移真实数据。

## 开源参考

- [Graphiti 的冲突边处理](https://github.com/getzep/graphiti/blob/c035afb7990b6077331a81e98b04efcfd9bf818/graphiti_core/utils/maintenance/edge_operations.py#L538-L570) 会保留旧事实，并在同一范围和有效期重叠时记录失效关系。本轮借鉴了保留历史与核对适用范围的思路，没有复制代码。项目采用 [Apache-2.0](https://github.com/getzep/graphiti/blob/main/LICENSE)。
- [controller-runtime 的 reconcileHandler](https://github.com/kubernetes-sigs/controller-runtime/blob/71f7db556ca57ce7ea6563f77d739f0d2a54233a/pkg/internal/controller/controller.go#L295-L345) 区分暂时失败、指定时间复核、终止本轮和等待新事件。本轮借鉴了持久化放弃状态和按新事件重新触发的边界。项目固定提交为 [71f7db5](https://github.com/kubernetes-sigs/controller-runtime/commit/71f7db556ca57ce7ea6563f77d739f0d2a54233b)，采用 [Apache-2.0](https://github.com/kubernetes-sigs/controller-runtime/blob/v0.21.0/LICENSE)。

## 验收

\`autonomy_review_test.mjs\` 覆盖四种决定、重复复核、旧问题与新问题、来源撤回、错误引用、超时取消、迟到回调、并发领取、票据过期、停用前置条件和旧回归兼容。一次实验不能证明稳定偏好、意识或语义判断正确。它只证明复核状态与证据边界按约定保存。
