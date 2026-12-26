# 私聊表情、语音与表达方式

功能默认关闭。使用 OneBot 11 的 [消息段](https://github.com/botuniverse/onebot-11/blob/master/message/segment.md) 和 [发送接口](https://github.com/botuniverse/onebot-11/blob/master/api/public.md)。只对已验证的主人好友私聊生效。群聊继续只收明确提及的文字，只发文字。原有撤回、急停、时限、授权和发送回执检查仍然生效。

## 启用范围

在本地私有配置的 channels.onebot.expression 下设置以下字段。绑定账号、会话和投递开关仍按 [OneBot 接入说明](ONEBOT.md) 配置。切换设置时递增 revision。

| 字段 | 说明 |
| --- | --- |
| enabled | 默认 false。启用后只在内置编排器的主人私聊使用 |
| packDir | 仓库外、当前机器人与主人独享的本机目录绝对路径。留空即可不加载图片 |
| voice | never 为关闭，requested 只响应明确请求，sometimes 还允许在合适的场合提供语音选择 |

创建适配器时，宿主通过 createOneBotAdapterServer(cfg, {voice}) 传入已授权的服务。使用 readyFor('tts')、synthesize(text) 和可选的 getConfig()、quotaLeft('tts')。适配器本身不保存密钥或选择供应商。独立启动且未注入服务时只使用文字和可用图片。宿主的 never、mirror、配额和服务可用性优先。只接收短句，清除表情占位，保留数字引用。等待最多 6.5 秒，准备失败退回文字。已交给宿主的合成请求可能继续执行，未知投递结果不重发。

本人说正在开会、在图书馆或不方便听时会安静 30 分钟，明确说散会或可以听可提前恢复。新的限制也会拦住尚未发出的媒体。语音和表情不能混发。两次主动媒体选择至少间隔两分钟，主动语音至少间隔十五分钟。明确请求仍需满足静音、权限和服务条件。

回复可以只是一句、一个标点或一个贴切的表情。连续用问题收尾、重复笑声开头或对方没说完时，按近期已确认的反应给出简短提示。模型决定实际说法。严肃话题沿用本项目风格模块的场景判断。这里没有接入全局聊天语料或学习其他人的口头禅。

## 本地图库

使用可信的本地配置、含 pack.json 的原始目录、独立复核标签文件和一个尚不存在的目标目录。只会创建新副本，无法覆盖旧目录。父目录应已存在。新增图片与标签不得提交到 Git。

```sh
node packages/expression/stage.mjs <config.json> <source-dir> <labels.json> <new-dir>
```

pack.json 的 items 数组每项包含 SHA-256 十六进制 id、单个文件名 file，以及可选 blocked、hold、avoid。标签文件的 version 为 1，labels 按摘要索引，每项包含 mood、tags 和 hold。被搁置、未复核、文件头不符、摘要不符、链接文件和超过 6 MiB 的图片不会进入副本。目录内的 reviewed.json 绑定机器人和主人。投递前重新检查清单、摘要和格式。模型只拿到图意，不能指定文件名、账号、地址或图片内容。

reviewSticker 在受信任的离线维护调用中接收图片字节和显式授权的 vision 回调。默认不联网。GIF 用独立工作线程抽帧，需宿主提供 omggif 和 pngjs。缺少依赖、超时、低置信、方向不清或图意冲突会留待复核。识别结果只产生候选，永远不会直接覆盖已有人工标注。此入口没有开启自动收图。

## 纠错和隐私

- 十分钟内可对刚刚成功发出的图片说「这张图是笑哭」「这张图别再用了」「这张图恢复默认」。发图失败或没有可靠回执时拒绝猜测。
- 指定旧图时只接受本会话中已确认的最近二十张图片，最长 24 小时。需为第一段 reply 且只含 id，其余都是明确纠错的文字。普通引用另走[主人私聊文字核验](ONEBOT.md)，不能修改标签。群聊、未知和已撤回编号不处理。重启即清空待引用记录。
- 本地纠错不交给模型，不参与反思。收到有效回执后，修改原子写入独立的 corrections.json。仅保存图片摘要、词表内改动和关联消息键摘要。收到相关撤回通知时移除对应变更。该目录只支持单写入进程，需使用本机文件权限保护。未收到撤回事件或磁盘不可用时无法保证撤回同步。最多 2048 次改动，写入失败返回 correctionSaved 为 false。
- 标签修改可跨会话保留，静音、近期图片和冷却记录仅存在当前进程的当前会话。表情文字、语音转写结果和图片字节不会作为成长指令。

运行 node --no-warnings scripts/expression_test.mjs 或 npm run check。测试使用临时文件、内存模拟的外发服务和本机回环 HTTP，不调用模型、语音接口或真实 QQ。

## 学到的说法审核

自动反思只会把主人已经确认的连续原话写成 `candidate`。候选包含原话片段、适用场景、来源消息和来源会话。它不会进入回复提示，也不能通过 `/expressions/:id/use` 被使用。

本地维护端可以对候选调用 `POST /expressions/:id/review`，请求体使用 `{"action":"approve","reviewer":"owner"}`、`reject` 或 `retire`。采纳前会再次检查原话来源仍在同一条主人私聊消息中。采纳、拒绝和撤销都会留下状态变化、审核者、备注以及来源快照到 `expression_reviews`。已采纳的表达只表示通过审核，当前版本仍不会自动改写回复口吻，后续接入会继续经过场景和私聊边界检查。

状态只能沿着候选到采纳、候选到拒绝、采纳到撤销移动。重复拒绝或撤销是幂等的，拒绝的候选不能再次采纳。来源随主人消息撤回或整条来源遗忘时会一起清除，审核记录也不会脱离原话单独留下。

这一版的状态机参考了 [MaiBot expression learner](https://github.com/Mai-with-u/MaiBot/blob/main/src/learners/expression_learner.py) 对来源、作者过滤和审核状态的处理，也参考了 [dsh-fish-soul](https://github.com/Britneycode/dsh-fish-soul) 对候选、证据和冲突的分层。两者分别为 GPL-3.0 和 MIT，本项目只采用公开设计契约，没有复制代码，也没有增加运行依赖。
