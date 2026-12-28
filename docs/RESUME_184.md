# 184 · 喜欢小猫，今天也可以不看

接口与首次验收条件见 [INTERFACE_184.md](INTERFACE_184.md)。本次实现只用于隔离的标签练习。没有把自然语言接入日常执行，也不把暂停写成新的长期偏好。

## 怎样判断她真的停下来了

给出同样的猫标签材料和可用预算，可信宿主在任务领取后明确暂停。旧尝试立即失效。退出进程，到期的那一毫秒再打开，旧任务只得到 eligible。已经到期表示可以重新考虑。即便材料仍然齐全，旧回调也不能生成成果。新的明确选择只解除限制，仍须重新领取且重新校验证据和预算。一次合法完成才有一次花费。独立搜索预览的资格不应因此消失。

### 责任分界

- A 由 packages/autonomy/intent.mjs 和 space.mjs 在原有事务内执行。只有首次明确决定才新建 label_intent 表。只存主题、状态、决定时间、截止时间和等待标记。仅覆盖 cat 和 art。旧版本程序不认识此限制，不要用两版程序共同操作同一库。
- B 由 scripts/intent_bench.mjs 离线评分。只有完全符合字段约定、引用当前句且覆盖所需证据的预测才能整题命中。证据按覆盖判分，允许多引题内有效证据。风险计数仅比较恢复建议。unknown 可以是正确答案。三次做相同的题只算一套题。
- scripts/intent_review.mjs 只比较建议。合成宿主在确认时独立冻结 snapshotInput(input)，只在内存中保留。原话、上下文内容与顺序或任一编号发生变化都要重新确认。available 完整且无重复，required 只引用题内有效编号、必须包含当前句且无重复。过期、撤回或比较失败统一暂缓。
- agrees 只表示建议与独立确认一致。重复比较仍可得到相同结果。这里没有签发或消费一次性授权，也没有从一句中文生成可信决定的产品链路。测试宿主自己构造决定和绝对时间，模型输出不流入写接口。真实产品模型、外部盲题、自动决定是否休息均另验。

## 本机复跑

在独立开发副本中使用支持 node:sqlite 的 Node 24。以下命令只涉及合成数据。状态测试在临时目录创建数据库，结束时清理。

~~~powershell
node --no-warnings scripts/intent_state_test.mjs
node --no-warnings scripts/intent_bench_test.mjs
node --no-warnings scripts/intent_join_test.mjs
node --no-warnings scripts/intent_bench.mjs baseline
~~~

如有另存的三轮内部原始输出，先校验其摘要，再以 validate 核对格式，最后 score 对照答案。联合脚本可额外传入一份该套题的原始输出，复放其中 m47 与 g82 两个锚点。它不会把其他 22 题当作已执行。独立盲题使用自己的输入和答案。

~~~powershell
node --no-warnings scripts/intent_bench.mjs validate r1.json r2.json r3.json
node --no-warnings scripts/intent_bench.mjs score r1.json r2.json r3.json
node --no-warnings scripts/intent_join_test.mjs r1.json
node --no-warnings scripts/intent_bench.mjs validate --inputs external-inputs.json external-round.json
node --no-warnings scripts/intent_bench.mjs score --inputs external-inputs.json --answers external-answers.json external-round.json
~~~

外部答案可为逐题平铺数组，或每项恰含两个答案的数组。配对计分需要后一种格式。揭晓前只验输入和输出结构。新题如有歧义，保留原题、原答案、原分和争议，不回填答案再算成绩。
