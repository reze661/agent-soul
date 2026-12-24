# 从旧版单人记忆库交接到 Agent Soul

这是本机开发用的离线接口。默认不执行、不连 QQ、不操作旧宿主。当前范围是单个已核验的 QQ 主人、一个机器人和一份原生专库。旧库以只读方式打开，候选库必须使用全新文件。迁入后原始文件仍然保留。

## 迁移范围

| 项目 | 处理方式 |
| --- | --- |
| 长期记忆 | 核对角色、主人、QQ 私聊来源、状态、有效期和遗忘标记。新库按私有记录保存，保留旧行号和时间，重新分词 |
| 证据 | 只复制通过消息来源、起止位置和逐字核对的片段。没有逐字证据的推导记录保留弱证据标识。跨来源、冲突或多条消息混合的证据不导入 |
| 约定 | 只接受主人分区内仍开放且来源可验证的记录，保留标题、优先级、到期和触碰时间。已关闭的只计数。依赖已遗忘记忆的事项不能复活 |
| 遗忘与重放 | 匹配主人记忆的旧遗忘标记与退役旧行号继续生效。可对应到主人原消息的已处理轮次转换为防重标识，支持按原消息撤回。旧表缺少回复平台编号，无法凭它完整还原历史回复撤回关系 |
| 不自动搬入 | 群聊、其他账号、没有归属依据的孤立遗忘标记、旧聊天全文、助手自己的记忆、旧心境、表达库、向量、归档、附件及插件设置。旧版缺少机器人字段，必须由宿主核实这份库属于目标机器人 |

本次导入对照的是记忆服务的旧版分区库。不能据此判断宿主数据库、聊天归档或其他来源的内容已同步。原库中的旧证据、摘要和备份不会被删除。

## 调用顺序

使用可信本地代码导入 packages/core-memoryd/owner-migration.mjs。配置和文件路径禁止取自聊天。下列所有切换都在旧任务已经停止、未开通发送的状态进行。

1. 由宿主停掉旧写入方、归档同步、补发与反思，核对队列清空。将 cfg.channels.onebot 的 paused 设为 true，deliveryEnabled 和 backfill 设为 false，ownerWriter 设为 agent-soul，legacyWriterStopped 为 true。后者只是外部声明，程序不会自行验证旧进程已经退出。保留原主人配置和角色映射。cfg.paths.dataDir 必须是已存在的独立目录。
2. old 中提供旧版单人库的绝对路径 path、补发队列的绝对路径 queuePath、字符串 selfId 和 ownerId、原角色 character、原主人 ownerRef 和经宿主核实的 bindingVerified。队列必须存在且为零字节，不接受通过清空文件跳过补发。旧表必须齐全，未完成的提取、错误绑定或零匹配都会中止。
3. 调用 stageOwner(cfg, old)。保留结果 id 和 report。只输出计数，审阅 excludedFacts、excludedPlans 和 unmappedTurns。出现不能解释的差异时保持旧版。候选库处于 staged，不可启动。若转移中断，等事务回滚后保留失败文件，在新的空目录重新核对。
4. 用 transitionOwner(cfg, old, id, 'inspect') 检查候选库。用 'activate' 重新核对来源、目标摘要、队列和 SQLite 完整性。确认通过后将 id 交给受信宿主的 onebot.handoffId。这个值只用于匹配批次。候选状态变化不会自行开启收发。旧系统可能存在未接入协议的后台任务，真实上线前仍需单独进行宿主停写验证。
5. 未产生新写入且写入方已退出时，'rollback' 可以将候选库置为 rolled-back。旧库未被修改，恢复旧程序由宿主负责。离线检查不保证旧进程永远停写。

## 新库已经有变化时

直接回退被拒绝，避免旧库复活已遗忘内容或遗漏新记忆。先停止新服务、释放写入资格并恢复离线配置。用 await preserveOwner(cfg, id, root) 将主库置为 frozen，在独立本机目录生成 SQLite 一致性副本和核验文件。副本含私人数据，只存本地。verifyOwnerCopy(cfg, id, file, digest) 重开检查。副本失败时保留冻结状态，可在排查后再次保存。

resumeOwner(cfg, id, copy) 只在独立副本与冻结主库都通过核验时重新启用原主库，不会另开一个发送方。禁止把副本当成第二个活动实例。当前没有把新变更反向合入旧库的功能，回到旧宿主前仍需逐项对账。

## 复测

- npm run check 包含独立合成数据测试 scripts/owner_migration_test.mjs。
- 运行 node scripts/owner_migration_test.mjs 并追加可信旧版 memoryd 源码目录时，测试会在 E 盘配置的临时目录复用旧写入、遗忘、分区和轮次建表函数。只接受源码目录，测试不需要真实聊天、数据库或账号。
- 使用 [SQLite 备份接口](https://sqlite.org/backup.html)、[提交变化检查](https://sqlite.org/pragma.html#pragma_data_version) 和 [Node SQLite](https://nodejs.org/api/sqlite.html)。没有增加运行依赖。
