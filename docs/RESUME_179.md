# 179 · 向别的 AI 求助

独立盲测只收到固定问题和积木规则，返回了 means counts mul sum counts sum div，与脚本候选一致。这里保留一次回答和离线重放，不能把一次答对写成长期能力。

这一版只做一个很小的离线练习。她先自己判断一组记录能不能算，再决定要不要把**最小的问题**交给另一个 AI。另一个 AI 返回的不是可执行代码，而是六个固定积木的后缀表达式。验证器会用另一批没有交给对方的原始数据检查结果。

## 练习题

几批记录各有一个平均等待时间和一个样本数。各批样本数可以不同。目标是求所有单次等待时间的平均值。

- \`means\` 是各批平均数列表。
- \`counts\` 是各批正整数样本数列表。
- \`mul\` 逐项相乘。
- \`sum\` 求一列的和。
- \`len\` 求一列长度。
- \`div\` 做标量除法。

只允许 \`means\`、\`counts\`、\`mul\`、\`sum\`、\`len\` 和 \`div\`，最多九个积木。没有 \`eval\`、网络、工具调用、任意名称或常数。

样本数刚好相等时，她自己可以直接算各批平均数的平均，不必求助。样本数不等时，先返回 \`needs-method\`，调用方可以明确选择 \`pass\` 或把题目交给 tutor。失败、超时、取消和撤回都不会留下方法。

## 离线演示

在仓库根目录用 Node.js 24 或更高版本运行，最后一个目录必须尚不存在。

\`\`\`sh
node --no-warnings scripts/autonomy_advice_demo.mjs advice-demo
\`\`\`

演示会先跑错的「平均数再平均」候选。原始反例是 \`[[2],[8,10,12]]\`，错法得到 6，直接展开单次记录的正确值是 8。随后验证候选

\`\`\`text
means counts mul sum counts sum div
\`\`\`

它在 86 组独立合成原始数据上通过。重开另一个 Node 进程后，给三批新的平均数和样本数，直接复用已验证的方法，不新增求助次数。撤回版本后同样的问题回到 \`unavailable\`。

## 存储边界

\`packages/autonomy/advice.mjs\` 的 \`adviceStore\` 使用和 170–175 相同的显式合成空间。调用方必须分别开启总空间和 advice 权限，再提供合成 grant。grant 绑定灵魂 ID、问题全文、来源标签、版本和有效期。每个空间有自己的票据、预算、版本和已验证方法。

- 先走本地解法。只有确实缺少方法时才领取一次票据。
- 调用方必须明确选择 \`ask\`。\`pass\` 不花预算。
- 题目只作为冻结对象交给 tutor。返回内容只接受固定积木，按预留的 86 组原始数据验证。
- 一个请求最多保留 30 秒。取消、超时、异常、暂停、时钟回拨、来源改版和撤回都会使票据失效。
- 已验证的方法可以跨进程复用到新例题。它只留在当前合成空间，不能进入普通 observations、聊天或真实记忆。
- 空间关闭前撤回会留下 retention 代次。把旧 SQLite 文件换回来会拒绝打开，避免旧方法复活。
- Advice 没有发送、发布、点赞、私信、真实模型连接或任意代码执行入口。

## 测试

\`\`\`sh
node --no-warnings scripts/autonomy_advice_test.mjs
\`\`\`

测试覆盖本地解法与不求助、错误答案的独立反例、固定题目和最小材料、两个连接竞争、跨空间票据、重启复用、撤回、有效期、策略暂停、预算、取消、超时、异常、改写数据库、旧备份恢复和离线网络拦截。

## 参考实现

设计借鉴了 Pydantic AI v1.0.0 的使用量限制思路。它把请求次数限制放在下一次请求之前检查，并把 token 统计放在响应之后检查。我们只参考了这个边界和测试组织方式，没有引入该库，也没有复制代码。

- Pydantic Services Inc. 与贡献者，\`pydantic-ai\` v1.0.0，MIT 许可。参考 [UsageLimits 与请求前检查](https://github.com/pydantic/pydantic-ai/blob/v1.0.0/pydantic_ai_slim/pydantic_ai/usage.py#L188-L207)、[token 检查](https://github.com/pydantic/pydantic-ai/blob/v1.0.0/pydantic_ai_slim/pydantic_ai/usage.py#L284-L319) 和 [限制测试](https://github.com/pydantic/pydantic-ai/blob/v1.0.0/tests/test_usage_limits.py#L27-L61)。许可见 [LICENSE](https://github.com/pydantic/pydantic-ai/blob/v1.0.0/LICENSE)。

上游只作设计参考，没有网络调用、依赖安装或代码复制。这里的 tutor 是测试调用方注入的函数，不是已经接入的外部 AI。
