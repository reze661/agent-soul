# OneBot 人格、关系和成长

本模块将公开角色、私人关系和会过期的状态分开管理。设计时参考了 [SillyTavern 角色设计](https://docs.sillytavern.app/usage/core-concepts/characterdesign/) 和 [Letta 记忆块](https://docs.letta.com/guides/agents/memory-blocks/)。语气、兴趣和成长规则沿用既有伴侣程序的行为，状态计算复用本项目的 state_tick 和 state_hint。

## 运行配置

- persona.publicPrompt 是可选的公开角色描述，最多 500 字符。群消息保留原有的同意、指定群、直接提及、长度和工具限制。这里不能填写私人关系。
- channels.onebot.ownerProfilePath 默认为空。启用时指定仓库外、本机的绝对 JSON 路径，用独立的文件权限保护。角色由宿主配置，消息正文不能选卡。必须使用已绑定主人、有效会话和已启用的私聊上下文。
- 文件包含 schema 数字 1、binding 和 ownerCard。binding 用 profileBinding(c) 生成，c 是已验证的 OneBot 配置。摘要只防止配错机器人或主人，无法代替本机文件权限。每个角色应使用独立文件。卡片为明文，禁止放入版本库或公开包。
- ownerCard 最多 2400 字符，替代通用 rolePrompt。可选 core 只取 values、self、about_master，各最多 500 字符。旧 style 不参与。可选 affect 是有时间戳的六维状态，超过六小时或时间异常就从中性开始。私聊状态只随已确认的收发更新，停留在本次会话中，不写全局状态表。
- 加载失败会中止本轮私聊。换卡、换会话、撤回消息或撤销授权都会使相关的未发送结果失效。正式切换时先暂停入口，改配置并递增 revision，再重启适配器。不要直接修改使用中的文件。
- 语气只提供当轮提示。转述、纠正、转移话题和告别有独立处理。短回应仅继承已送达且未撤回的轮次，最长 18 分钟。需要倾听、改口或收住时暂不引入额外旧记忆、事项、偏好或状态提示。模型仍能看到原始输入和允许保留的近期对话。

## 旧库检查

reviewLegacy(c, {coreDb, pluginDb, viewDb, character, now}) 只在本地维护时使用。调用者应先核实来源，传入受控快照的只读 SQLite 连接。任一来源可省略。返回的草稿包含私人内容，必须留在受保护目录。它缺少运行卡所需的字段，不能直接启用。

旧核心表没有账号归属，必须人工核对三项内容。旧成长仅列入有五个不同时间、跨三个自然日、每条证据均为同一主人私聊的生效项。旧记录没有完整摘要编号，时间去重只能帮助筛选。手动旧条目和混合来源不自动迁入。旧全局情绪不迁入。

loadViews 只按指定角色读取自己在有效事件里留下的观看感受。28 天内至少三条不同反应，跨两天，最近一次在 14 天内，还要排除反向证据。interests 仅保存汇总类别、固定细节标签与计数时间。提问涉及偏好时才选一项。来源有变动或删除时，重新核对并替换快照。当前没有接通实时浏览或自动清除旧快照的后台任务。

## 离线维护

在受信任的本地环境运行以下命令。三个参数依次为私有配置文件、操作文件和原卡同目录的新 JSON 文件。命令不会覆盖已有文件，也不会更改运行配置。

```sh
node packages/persona/stage.mjs <config.json> <operation.json> <new-profile.json>
```

操作示例使用毫秒时间，实际操作用当前时间并保持递增。

```json
{"action":"add","target":"perspective","text":"偏爱留有余地的故事结局","at":1752300000000}
```

- approve 和 remove 使用 id，clear 清空条目。所有操作都要有 at。回退时重新选用旧文件并更新配置版本。
- observe 仅供可信的主人私聊整理程序离线调用。source 固定为 owner-digest，digest 为宿主计算的稳定批次摘要，格式是 64 位小写十六进制。at 为原批次时间。proposals 最多处理三项，字段包括 target、text 和可选的 same、contradicts 数字编号。target 仅支持 character 和 perspective。禁止将聊天正文、群消息或未经验证的模型输出直接传给维护接口。
- 默认五批跨三天才进入待确认，按 UTC+8 划分日期。只有本地操作明确指定 autoApply 为 true 才会在达到阈值时生效。待确认或观察中条目 45 天无更新后在下次维护时淘汰。总计最多 40 项，生效 8 项，每轮最多使用 5 项。当前未连接自动成长提取器或管理界面。

运行 node --no-warnings scripts/persona_test.mjs 或 npm run check。测试使用虚构配置、临时文件和内存数据库，不调用模型或 QQ。
