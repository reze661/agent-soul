# 从旧版单人记忆库交接到 Agent Soul

这是本机开发用的离线接口。默认不执行、不连 QQ、不操作旧宿主。当前范围是单个已核验的 QQ 主人、一个机器人和一份原生专库。旧库以只读方式打开，候选库必须使用全新文件。迁入后原始文件仍然保留。

## 迁移范围

| 项目 | 处理方式 |
| --- | --- |
| 长期记忆 | 核对角色、主人、QQ 私聊来源、状态、有效期和遗忘标记。只有带有效逐字引文、引文与 content 完全相同、kind 为 fact 且没有 about 主体标记的主人事实才进入 active/private。owner_id 指向机器人或 self、source_type 为 shared/relationship/self，以及内容出现“我们一起”“我和你”“咱们”“共同”等明显共同经历用语时，保留在旧库待审。共同事件、关系事件、助手自身记忆和无引文推导不自动私有化。新库按私有记录保存，保留旧行号和时间，重新分词 |
| 证据 | 只复制通过消息来源、起止位置和逐字核对的片段。没有逐字证据或只有 derived 关系的事实不进入 active/private，留在旧库待审。跨来源、冲突或多条消息混合的证据不导入 |
| 约定 | 只接受主人分区内仍开放且来源可验证的记录，保留标题、优先级、到期和触碰时间。已关闭的只计数。依赖已遗忘记忆的事项不能复活 |
| 遗忘与重放 | 匹配主人记忆的旧遗忘标记与退役旧行号继续生效。可对应到主人原消息的已处理轮次转换为防重标识，支持按原消息撤回。旧表缺少回复平台编号，无法凭它完整还原历史回复撤回关系 |
| 不自动搬入 | 群聊、其他账号、没有归属依据的孤立遗忘标记、旧聊天全文、助手自己的记忆、旧心境、表达库、向量、归档、附件及插件设置。旧版缺少机器人字段，必须由宿主核实这份库属于目标机器人 |

本次导入对照的是记忆服务的旧版分区库。不能据此判断宿主数据库、聊天归档或其他来源的内容已同步。原库中的旧证据、摘要和备份不会被删除。

## 调用顺序

使用可信本地代码导入 packages/core-memoryd/owner-migration.mjs。配置和文件路径禁止取自聊天。下列所有切换都在旧任务已经停止、未开通发送的状态进行。

1. 由宿主停掉旧写入方、归档同步、补发与反思，核对队列清空。将 cfg.channels.onebot 的 paused 设为 true，deliveryEnabled 和 backfill 设为 false，ownerWriter 设为 agent-soul，legacyWriterStopped 为 true。后者只是外部声明，程序不会自行验证旧进程已经退出。保留原主人配置和角色映射。cfg.paths.dataDir 必须是已存在的独立目录。
2. old 中提供旧版单人库的绝对路径 path、补发队列的绝对路径 queuePath、字符串 selfId 和 ownerId、原角色 character、原主人 ownerRef 和经宿主核实的 bindingVerified。队列必须存在且为零字节，不接受通过清空文件跳过补发。旧表必须齐全，未完成的提取、错误绑定或零匹配都会中止。
3. 调用 stageOwner(cfg, old)。保留结果 id 和 report。只输出计数，审阅 excludedFacts、excludedPlans 和 unmappedTurns。出现不能解释的差异时保持旧版。候选库处于 staged，不可启动。若转移中断，等事务回滚后保留失败文件，在新的空目录重新核对。开放约定的 due_at 会和可信交接时刻比较，已到或过期的记录不进入 open_loops。可由可信宿主设置 `channels.onebot.handoffAt` 为正整数毫秒时间，省略时使用调用当下的 `Date.now()`，不能从旧聊天内容推测交接时间。
4. 用 transitionOwner(cfg, old, id, 'inspect') 检查候选库。用 'activate' 重新核对来源、目标摘要、队列和 SQLite 完整性。确认通过后将 id 交给受信宿主的 onebot.handoffId。这个值只用于匹配批次。候选状态变化不会自行开启收发。旧系统可能存在未接入协议的后台任务，真实上线前仍需单独进行宿主停写验证。
5. 未产生新写入且写入方已退出时，'rollback' 可以将候选库置为 rolled-back。旧库未被修改，恢复旧程序由宿主负责。离线检查不保证旧进程永远停写。

## 逐条复核旧约定

默认只供私聊查询。155 在新建候选库时核对已完成的主人轮次、完整原话、反思来源、关联事实和时间。原话必须和标题、引文一致，且主题适合事后询问。旧记录仍保留 `migration` 来源。缺少已完成轮次映射、只有摘要或截取片段、手工事项、明确的定时提醒及旧版已迁入但没有证明的记录，都不能用此接口升级为主动回访。程序不会从残缺资料推测原话或重新激活旧批次。

在激活后、投递前操作。沿用上文的离线配置和已核实的 `handoffId`，设定实际使用的 `sessionId`、`revision`。停止全部入口并释放写入锁。维护程序直接导入 `packages/core-memoryd/owner-plan-review.mjs`，不接受聊天命令。以下示例从仓库或解包根目录执行，`cfg` 和 `selectedId` 由本机维护者提供。列表含私人文字，请勿写入日志。核对原话和对象、到期时间及时区、主人意愿，以及后续是否已经取消、改期或完成。四项均确认后，才可提交这条决定。

```js
import { inspectPlans, reviewPlan } from './packages/core-memoryd/owner-plan-review.mjs'

const rows = inspectPlans(cfg)
const row = rows.find(item => item.id === selectedId)
if (!row) throw Error('请重新核对候选')
reviewPlan(cfg, {
  id: row.id, digest: row.digest, decision: 'approve',
  sourceChecked: true, timeChecked: true, ownerAgreed: true, changesChecked: true
})
```

撤销时重新查找该项，调用 `reviewPlan(cfg, {id: row.id, digest: row.digest, decision: 'revoke'})`。到期后不接受新批准。复核会改变目标数据库，之后若要切换请走下文的保全流程。批准只适用于本批次的指定原话、证据、时间、会话和版本。本地声明需人工核对，程序无法证明停机期间没有遗漏更正。

存在可核验来源时，迁移会在数据目录创建 `plan-reviews-*.generation`，内容仅为随机标记。收到取消等消息后轮换标记，使本批旧批准及已经打开的待审请求同时失效。标记缺失时原批准无效，损坏或写入失败时停止相关主动操作并离线核查目录权限。数据库副本不包含这个独立文件，切勿恢复旧标记。还原或切换目录后须重新核对。详见[运行条件和暂停范围](INITIATIVE.md)。

## 新库已经有变化时

直接回退被拒绝，避免旧库复活已遗忘内容或遗漏新记忆。先停止新服务、释放写入资格并恢复离线配置。用 await preserveOwner(cfg, id, root) 将主库置为 frozen，在独立本机目录生成 SQLite 一致性副本和核验文件。副本含私人数据，只存本地。verifyOwnerCopy(cfg, id, file, digest) 重开检查。副本失败时保留冻结状态，可在排查后再次保存。

resumeOwner(cfg, id, copy) 只在独立副本与冻结主库都通过核验时重新启用原主库，不会另开一个发送方。禁止把副本当成第二个活动实例。当前没有把新变更反向合入旧库的功能，回到旧宿主前仍需逐项对账。

## 纠正、约定与撤回后的恢复

启用交接后，纠正、约定处理及来源撤回会更新主库内的代次和值相同的独立文件 `<主库路径>.retention`。文件只含随机标记，不含原话。恢复时保留当前标记，避免从历史副本覆盖它。核验某个历史副本的完整性不等于准许它上线。即使旧主库和旧副本彼此匹配，启用、读取与写入仍须通过当前代次核对。

遇到缺失、不同步或写入中断，请保持停写并保存现场，用受信的最近记录和撤回清单离线对账。不要删除或手改标记来恢复运行。该保护无法识别主库和独立标记同时被整盘回滚的情况，也不清除旧备份。请单独保护最新代次和撤回记录。旧版未生成代次且库内外均无标记时仍兼容读取。

## 复测

- npm run check 包含独立合成数据测试 scripts/owner_migration_test.mjs。
- 运行 node scripts/owner_migration_test.mjs 并追加可信旧版 memoryd 源码目录时，测试会在 E 盘配置的临时目录复用旧写入、遗忘、分区和轮次建表函数。只接受源码目录，测试不需要真实聊天、数据库或账号。
- 使用 [SQLite 备份接口](https://sqlite.org/backup.html)、[提交变化检查](https://sqlite.org/pragma.html#pragma_data_version) 和 [Node SQLite](https://nodejs.org/api/sqlite.html)。没有增加运行依赖。
