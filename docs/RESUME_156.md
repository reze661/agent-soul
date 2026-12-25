# Agent Soul 156 技术交接

本机分支 `integration/156` 从 [155](RESUME_155.md) 接续，DSH 版本 `1.2.0-dev.156`。本轮补[功能核对](MIGRATION_138_152.md)中的 18、20、36 项。旧核对记录保留当时的测试结果。日常仍用 138，未安装、未更新实际配置、未连接真实 QQ 或读入私人素材。

## 已接通的部分

- 主人引用已确认的本人输入或助手文字回复时，`owner-context.mjs` 按身份、会话、原文和关联来源检查。撤回任一端、原引用失效、窗口滚动或重启后不再使用。已发贴图的描述和合成语音的台词不冒充可引用的文字。
- `ingress.mjs` 记录文字与附件的位置。`inbound.mjs` 根据受信资源名取件、去重和处理失败。`recognize.mjs` 限制格式、清理附属信息并调用宿主识别接口。`forward.mjs` 只为已关联的取件回包放宽大小。详见 [OneBot 说明](ONEBOT.md)。
- 这类回合独立走会话模型和投递检查。只用当前文字、被引用的已核实原文及本次识别材料，使用文字回答。模型未确认、超时、授权变化、来源撤回、断线或急停均不会补发。面板的 QQ 入口详情只展示三项状态。
- 识别接口通过宿主注入，默认关闭。真实桥若只有路径或网址，须提供按当前消息校验的取件函数。尚未验证实际账号的文件标识、桥回包、模型识别准确率、口音及真实费用。视频、群附件、引用图片、跨会话追溯和以语音执行控制操作均未开放。

## 对照与复验

- 按本机 138 宿主的 `channels/onebot.js`、`gateway-dispatch.js`、`gateway-media.js`、`gateway.js`、`voice.js` 和 `index.js` 核对事件段、引用、识图和转写签名。旧宿主基于 [Fish Soul](https://github.com/Britneycode/dsh-fish-soul) 0.19.18，另有本地补丁。新入口沿用 Agent Soul 的身份、回执、GIF 抽帧、冷却与急停流程。保留 MIT 许可和[第三方说明](../THIRD_PARTY_NOTICES.md)，不打包旧宿主、可选解码器或个人材料。
- `npm run check` 新增 `owner_quote_test.mjs`、`recognize_test.mjs`、`inbound_runtime_test.mjs`、`inbound_ws_test.mjs`。脚本在 `scripts/` 下，均可加解包根目录。覆盖来源、并发撤回、超时、格式、附属信息清理、识别额度、只读状态、文字回退和重启防重。
- `node --no-warnings scripts/onebot_ws_test.mjs` 另需测试环境的 ws 服务端。使用模拟登录、已验证连接、断开后晚到的旧回包和新一轮图文，核对发送目标。实际 DSH 组件和离线浏览器依据 [构建说明](DSH_RUNTIME.md) 验收。测试不上传真实媒体，不请求真实识别模型。
- 后续建议先对照日记和人物页的数据来源、身份和可见范围。单独保留显式定时提醒、跨平台账号绑定、真实提供者和桥的兼容性、停写备份与回退演练。开发和迁移准备完成后统一安装。
