# 171 · 醒来只复核现在

[170 的个人空间](RESUME_170.md) 需要外部逐次指定何时开始、认领和完成。171 加入可单独启动和停止的本地时钟。没有来信也可以留下一条问题。没有新依据时跳过判断，错过的时段不会逐次补跑。

**范围**　仅用于受控合成实验，默认关闭。不会启动 QQ、DSH、模型、网络工具或系统服务。真实定时器只在明确启动的 Node 进程里运行。关闭进程后要由调用方重新启动驱动，本轮没有安装开机任务、后台守护或系统唤醒组件。DSH 插件仍为 dev.168，状态协议 161。

## 运行

使用 Node.js 22.13 以上版本，推荐 24。无需安装依赖、配置账号或更改系统时间。

```sh
node --no-warnings scripts/autonomy_clock_demo.mjs
```

默认创建独立临时目录，最后一行是 `clock-report.json` 所在位置。也可追加仓库外的全新本地目录，父目录须已存在。已有路径会被拒绝。每组使用不同的合成空间。示例会自行停止并关闭数据库。

[示例程序](../scripts/autonomy_clock_demo.mjs) 包含两类不同的验证。

- **四个模拟夜晚**　每半小时有一次机会，20:30 留下问题，21:00 没有新材料。关闭数据库、推进到次日 08:00 再重新打开。相对于原来 21:30 的下一期，已经错过 21 个更早的时段。到 08:00 仅检查当下，绝不排入 21 次积压任务。
- **三次真实回调**　另开一个空间使用本机定时器，间隔 200 毫秒。先留下问题，再安静一次。示例在第二次回调之后加入一份虚构材料，第三次完成比较。之后主动停止。报告记录从启动到每次触发的累计毫秒数，运行耗时允许波动。

| 场景 | 次日的实际处理 | 到期检查 | 进入判断流程 | 完成次数 |
| --- | --- | ---: | ---: | ---: |
| new | 新材料到达，08:00 续做一次，08:30 静默 | 4 | 2 | 1 |
| unchanged | 没有变化，保留问题 | 4 | 1 | 0 |
| paused | 21:00 主动关停，08:00 重新开启，旧回调失效，08:30 才处理 | 3 | 2 | 1 |
| withdrawn | 依赖的印象被撤回，问题随之清除 | 4 | 2 | 0 |

报告中的 `checks` 是已到期且有效的检查，`reviews` 是进入判断流程的次数，包含预算不足或最终搁置的分支。`spent` 只统计实际完成的本地比较。一次没有变化的检查仍会核对数据库、到期记录与许可，推进时间和恢复代次。它没有重新提炼兴趣、重复执行或增加模型调用。整套实验都没有接入模型。

## 控制和恢复

[空间接口](../packages/autonomy/space.mjs) 与 [定时器](../packages/autonomy/clock.mjs) 将持久设置和当前进程分开。只有首次明确开启时才在合成空间里增加[时间记录和触发器](../packages/autonomy/schema.mjs)。单纯打开 170 的数据目录不会自动建新表。若要保留原来的旧实验，先在独立目录重新生成材料。不要将旧版程序与新版程序混用在同一个实验目录。

| 操作 | 效果 |
| --- | --- |
| `space.schedule({ enabled:true, intervalMs }, now)` | 需要个人空间本身已开启。接受 100 毫秒至 24 小时的整数间隔。重复应用同一有效设置保留原截止时间。 |
| `space.clockState()` | 返回当前排期、运行代次和累计计数。读取不推进时间。 |
| `startClock(space, { onTick, onError })` | 仅驱动现有排期。一次只安排一个回调。进程重启时恢复原来的下一次时间。 |
| `driver.stop()` | 取消当前进程的定时器，已经排队的旧回调也不再处理。保留库里的排期，允许另一个进程接手。 |
| `space.schedule({ enabled:false }, now)` | 持久停用，清除下一次时间。再次开启要换运行代次，并从重新开启的时间起算。 |
| `space.configure({ enabled:false, budget:0 }, now)` | 关闭个人空间，并使排期失效。仅打开空间不会顺带打开时钟。 |

生产者通过原有的 `observe`、`withdraw` 提供或撤回合法的合成材料。驱动只得到动作状态、是否判断、错过时段数和下次时间，不收到原始材料、问题内容和执行令牌。回调供本地同步观察使用。不要在回调中执行外发或长任务。

### 一次有效检查

1. 驱动使用单次定时器，长等待分成最多一分钟的片段。进程真正收到回调时取当前时间，检查持久排期与代次。提前、过期代次和已停用的回调不消费时段。实际系统休眠后能否立刻执行还取决于操作系统和事件循环。
2. 到期后在短事务中检查过期来源和失效租约。来源变化、权限变动和尝试状态更新会标记需要复核。没有变化时只更新下一次检查和计数。下一期按本次实际检查时间加间隔计算。
3. 每次只开一个问题或继续一个问题。复用 170 的兴趣判断、证据引用、预算、认领和结算。用过的样本不能被时钟自动改成新问题。若一次收到两份新样本，先用第一份回答，较新的未使用样本可留给下一次复核。不会在同一次唤醒中循环追赶。
4. 结果、用量和排期在同一事务中更新。两个进程同时到期，先提交者推进时间，后到者发现还没到下一期。写结果失败时排期也回滚。数据库与独立代次文件不一致时仍按 170 的约定拒绝继续，两个文件同时回滚的限制依然存在。
5. 若采样时间落后于另一写入者，驱动允许同一代次延迟一秒重查一次。仍然回拨则停止本地驱动。停用、改期或存储异常也会让本地驱动停止。需要调用方处理异常并决定何时重启。

这里的工作仅限于现有的短小、确定性计算。持久运行、网页请求、模型思考或消息发出都不应放进该事务。独立时钟本身无法证明自主选题或主观体验，题材和问句仍来自 170 的规则。

## 回归与借鉴

```sh
node --no-warnings scripts/autonomy_clock_test.mjs
node --no-warnings scripts/autonomy_clock_race_test.mjs
```

[时钟测试](../scripts/autonomy_clock_test.mjs) 包括停用和迟到回调、时间回拨、材料突发、预算、过期、写入失败回滚和真实定时器。[并发测试](../scripts/autonomy_clock_race_test.mjs) 使用独立写入者、两个同时就绪的工作进程和全新核对进程。两项均纳入 test 和 check。

- [APScheduler 的错过执行与合并](https://apscheduler.readthedocs.io/en/3.x/userguide.html#missed-job-executions-and-coalescing) 和 [3.11.0 调度实现](https://github.com/agronholm/apscheduler/blob/3.11.0/src/apscheduler/schedulers/base.py#L1086-L1100) 提供了合并过期时段的参照。本地固定间隔用一次整数除法计算跳过时段数。感谢 Alex Grönholm，见 [MIT 许可](https://github.com/agronholm/apscheduler/blob/3.11.0/LICENSE.txt)。
- 复查 Nous Research 的 Hermes Agent [调度前置检查](https://github.com/NousResearch/hermes-agent/blob/e366b0188e89e0282de9c31873a6ec794eeb6c0d/cron/scheduler_tick.py#L118-L157)、[暂停与恢复](https://github.com/NousResearch/hermes-agent/blob/e366b0188e89e0282de9c31873a6ec794eeb6c0d/cron/jobs.py#L2177-L2214) 和[变化标记](https://github.com/NousResearch/hermes-agent/blob/e366b0188e89e0282de9c31873a6ec794eeb6c0d/cron/scheduler.py#L1497-L1534)，据此分开处理无变化、显式停用与进程中断。
- 复查 [OpenClaw 的触发条件](https://github.com/openclaw/openclaw/blob/40c50e8b9a824bfd3681ca1edad513925e4aea5b/src/cron/service/timer-execution.ts#L314-L348)，允许更新检查状态而不执行。两项 MIT 项目的取样范围和许可见 [169 研究](AUTONOMY_RESEARCH.md)。
- 对照 [Node.js 定时器说明](https://nodejs.org/api/timers.html#settimeoutcallback-delay-args)，回调到达时重新校验时间。上述实现只作设计参考，没有复制第三方代码或引入运行依赖。
