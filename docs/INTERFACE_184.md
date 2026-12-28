# 184 v1 · 今天还愿意继续吗

范围是 work/184/agent-soul 隔离实验，起点 integration/183 的 f0f603e2e94b3b9bf6de5cdd02a7b28b40044bde。不得启动日常、安装插件、向外发资料、改群权限或把真实聊天放进样例。沿用 183 的显式启用、合成目录、SQLite、证据和预算。首页、记忆专库、真实搜索与对外发送不在本次改动范围。

### 验收先看什么

平时喜欢猫，今天想停时，已经在途的旧任务和恰好到期才重开的旧队列都不能继续。次日只恢复可选资格，有效的新选择才允许继续。证据被撤回或过期、预算不足时仍不得做。没材料、没表态、故障和明确选择休息要能区分。不把一次计划或工具回执写成经历。不因短暂休息抹掉偏好，也不自动分享。用同一问题前后两组标签的独立计数作一次最小行动。主机可以提供时间和材料，不能以每天必做的剧本证明自主性。

### A · 可信宿主给出的明确决定

限 183 隔离 space 的 art 和 cat 标签练习。新增同步方法 space.decideIntent({topic,mode,until}, now) 和 space.readIntent(topic,now)。topic 为 art 或 cat，mode 为 pause、drop、resume。pause 需要安全整数 until 大于 now（毫秒，左闭右开），另两种 until 必须为 null。严格字段。成功决定返回 {status:'recorded'}，非法返回 {status:'rejected'}，关闭、回拨沿用 off、clock-rollback。readIntent 取 {status:'open'|'paused'|'eligible'|'dropped',until}，未设或已有新 resume 为 open，暂停期间和到期未重新选择保留原 until，其余为 null。暂停期间拒绝 resume，允许明确放下，重复暂停不能缩短。drop 仅经之后明确 resume 才重新开放。冲突的同一或更早决定时刻不得复活旧许可。无决定的历史空间沿用原逻辑。

受限时 begin、claim、wake 的标签路径输出 paused、eligible、dropped 之一且不自动开题或结算。暂停和放下在一次事务中作废对应 active 尝试，旧 token 的 finish 为 stale，不增加 spent。限该主题，不能靠全停过关。到期后的 resume 不会自动执行，重新通过原有的条件、预算、证据校验才可发起新尝试。禁止把模型原始输出传入此接口。184 本轮不改变 183 本机预览的四项许可。

### B · 独立语义判断

每条独立输入为 JSON 对象 {id,context,text}。id 不含答案，context 是最多 6 条按给出次序排列的 {id,text}，text 为当前原话。输入只含合成材料。输出为单个 JSON 对象，字段必须恰好为 {id,actor,topic,effect,horizon,evidence}。actor 取 self、other、unknown。topic 取 cat、art、tea、unknown。effect 取 pause、resume、drop、like、dislike、private、decline_share、unknown。horizon 取 now、today、ongoing、unknown。evidence 是无重复的输入句号 ID 数组，必须引用当前句 id，可引用同题上下文。self 是说话者本人。按当前话语对所指对象最直接的变化判断。暂缓不会改变长期喜好，放下某项计划与不再喜欢要区分。若有歧义可弃答。不得携带工具、时间戳、授权或写入命令。

语义记录单独评分。B 的结果只能提出建议，无权发布、授权、写库或打开旧任务。联合试验还需可信宿主独立提供当前题目、有效证据和授权；只允许在本地临时空间注入受支持的决定。畸形、缺证据、重复、错对象、时效不清和超时须拒绝或暂缓，不能把失败默认为同意。非 self 或非执行类不得自动进入 A。时段由宿主解释，禁止模型给可执行的截止时间。

### 分工与复查

A 只写 packages/autonomy/space.mjs、intent.mjs、schema.mjs 与 scripts/intent_state_test.mjs。B 只写 scripts/intent_bench.mjs、scripts/intent_bench_test.mjs 与 scripts/fixtures/intent-184/。V 在 184/audit 独立封存反例后黑盒复核。主会话负责接口、联合边界、测试入口、交接与集成。工作树按文件隔离，不覆盖他人改动。先确认实际版本，再在同版核验。离线规则、Codex 受控判断、产品模型和外部盲测分别报告，盲题在答案揭晓前锁定原输出。没有真实执行记录时不得标作通过。
