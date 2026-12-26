# 172 · 小鱼想问什么？

[171 的时钟](RESUME_171.md) 解决了何时醒来。现在，给它一些没有题目和问句模板的材料，可以留下一件自己想弄明白的事，也可以什么都不问。问题保存在合成空间里，不会发给任何人。

**这是独立研究实验。** 五组材料均为虚构，首次回答来自五个彼此独立的模型会话。仓库提供的是提问接口、核验程序和这五次的离线回放。插件仍为 dev.168，状态协议 161。没有安装推理服务，也没有在聊天或宿主中开启后台提问。

## 先看两次渡口

> 午后我坐在渡口的长凳上，两班船靠岸时，候船厅里的木椅都轻轻响了几声。
>
> 临水那扇窗的玻璃上贴着几根窄纸条，靠近窗框的两根卷起了边，中间那根还平贴着。

过去在空礼堂见过几张椅背接连晃动的那组，问的是 **“船靠岸时，那几声轻响来自同一张木椅，还是像礼堂里椅背的晃动那样，一张接着一张？”**

保留渡口的两条记录，换成在装裱铺帮忙、碰到纸条断裂的经历，得到 **“把同一张纸裁成的纸条分别贴在窗框旁和玻璃中央，先卷边的那些纸条一个月后揭下来时会更容易断吗？”**

| 对照 | 首次答复中可以观察到什么 | 可核对的引文编号 |
| --- | --- | --- |
| fern · 礼堂与渡口 | 留意到木椅的声音，想分辨是否接连发生 | 1、4 |
| bay · 装裱铺与同一渡口 | 转向纸条卷边与断裂的关系 | 1、3 |
| hill · 保留礼堂经历，换成桥洞 | 想分辨实际落球声与回声，只引用当下记录 | 4 |
| wind · 白瓷碗 | 只返回休息标记，没有提供理由 | 无 |
| pool · 残缺目录 | 询问篇名中“双环”的范围，承认没见过正文和图 | 4、3 |

出材料的会话先单独写好五组陈述。共用规则和材料固定后，每个作答会话只读一份编号记录和同一份规则。每组只取首次回答，不挑选、不重试。编号、深度、全文、提问规则和原始答复都在[公开样例](../scripts/fixtures/autonomy_inquiry.json)里。表中的概括是事后阅读说明，没有发给作答者。

**怎么解读**　四次提问，一次休息，七处引文都能按编号逐字找到。休息没有写入问题。单次对照能展示差异，无法分离采样随机性和经历的影响，也无法确认稳定偏好、自主意识或语义推理正确。引用正确只说明原文存在。没有查明木椅的真实声源，也没有读到目录里的正文。

## 在本地复核

使用 Node.js 22.13 或更高版本，推荐 24。无需依赖、账号或模型。以下命令在仓库根目录运行。

```sh
npm run demo:inquiry
node --no-warnings scripts/autonomy_inquiry_test.mjs
node --no-warnings scripts/autonomy_clock_race_test.mjs
```

[回放脚本](../scripts/autonomy_inquiry_demo.mjs) 默认在系统临时目录建立五份各自独立的合成空间，打印 `inquiry-report.json` 的位置。也可以将一个仓库外、尚不存在的本地目录作为首个参数。回放先核对完整的提问规则和每一条记录，再返回已保存的答复。随后关闭并重开数据库，检查无新材料时保持安静，最后撤回引用过的来源并核对问题消失。公开样例和报告会保留，数据库撤回不会修改这些独立文件。

**重做盲测时**　另起干净的会话，先固定新的陈述记录和规则。每份输入只送出 `request`，不提供公开样例里的答复、预期状态、表格标题和其他组别。失败和静默都要记录。没有自行推理的回放不能作为第二次盲测。

## 接到实验时钟

1. 在新建的合成空间依次显式启用 `configure`、`schedule` 和 `setInquiry({enabled:true,limit:1}, now)`。默认不创建提问表。旧的猫咪和配色实验仍可独立回归。
2. 通过 `observe` 提供 `origin: 'synthetic'`、`actor: 'self'`、`scope: 'self'`、`topic: 'open'` 的记录。过去用 `past / note`，新材料用 `present / read`、`report` 或 `headline`。每条 4–240 个 UTF-16 代码单元，并有独立来源、修订号、观察时间和失效时间。深度由提供者声明，系统不会据此获取网页。
3. 只有过去的记录不能触发提问。时钟到期时，最多取最近四条过去和本批最近四条新材料，按观察时间降序、来源编号排序。一次领取消耗整批，超出窗口的记录不在之后补发。领取前材料变化可以重建这一批。时钟只显示 `inquiry-ready` 等状态，不带正文、问题或票据。
4. 由本地调用方显式传入可信的异步函数。它收到统一指令、编号、类别、阅读深度和文本，以及一个独立的取消信号。调用发生在 SQLite 事务外。内核没有默认提供者、网络请求、工具执行或自动重试。

```js
import { askOnce } from './packages/autonomy/inquiry.mjs'

// space 已启用，tick 来自本次 space.wake，now 与该时钟共用时间基准。
// propose(request, signal) 由调用者提供，只返回 JSON 对象。
if (tick.status === 'inquiry-ready') {
  const outcome = await askOnce(space, propose, now, {timeoutMs: 30_000})
  const saved = space.inquiries(now())
}
```

### 次数、失败与撤回

- 空间预算为零时禁止提问。标签比较的 `spent` 与提问的 `used` 分开计数，提问上限为 0–100。领取时原子计一次。停用、重启、休息、超时和格式错误都不会退还次数。
- `takeInquiry` 和 `finishInquiry` 是分步接口。一次性票据从本轮到期检查开始计时，120 秒失效。双进程只能有一个领取者。提问接口默认最多等待异步响应 30 秒，超时发出取消信号并拒收结果。调用方需配合取消，无法强制终止同进程阻塞代码或收回已经送出的材料。
- 只接受 `rest` 或一条带问号、含汉字、附 1–4 条原文依据的问题。至少一条来自本批新材料。逐条核对正整数编号、连续原文和来源指纹。拒绝重复编号、额外动作字段和直接照抄的句子。归一化后的相同问题只保留一条。程序不能自动判断语义支持程度。
- 每个问题关联本轮提供的所有材料，包括未引用的上下文。撤回、过期、修订替换或更新的越界记录会使相关问题和待处理请求失效。已交给模型的那一批遇到新记录时作废，迟到答复不得写入。暂停提问会隐藏已存问题并清理待处理批次。关闭时钟或个人空间后，须重新显式启用提问。
- [提问测试](../scripts/autonomy_inquiry_test.mjs) 覆盖回拨、改权、并发撤回、错误引用、静默、迟到回调、重启与旧任务租约恢复。[跨进程测试](../scripts/autonomy_clock_race_test.mjs) 启动两个就绪的工作进程争取同一批材料，再由独立进程核对次数和撤回。

## 参考了哪些开源实现

- Joon Sung Park 等人的 [Generative Agents](https://arxiv.org/abs/2304.03442) 在[反思模块中按经历提出焦点问题](https://github.com/joonspk-research/generative_agents/blob/fe05a71d3e4ed7d10bf68aa4eda6dd995ec070f4/reverie/backend_server/persona/cognitive_modules/reflect.py#L109-L132)。本实验沿用从近期经历出发的做法，允许零个或一个问题。复查[编号转来源的代码](https://github.com/joonspk-research/generative_agents/blob/fe05a71d3e4ed7d10bf68aa4eda6dd995ec070f4/reverie/backend_server/persona/cognitive_modules/reflect.py#L38-L55)后，明确拒绝负编号、越界或错引，不使用占位来源。见 [Apache-2.0 许可](https://github.com/joonspk-research/generative_agents/blob/fe05a71d3e4ed7d10bf68aa4eda6dd995ec070f4/LICENSE)。
- Stanford Open Virtual Assistant Lab 的 STORM 使用[历史记录和停止条件](https://github.com/stanford-oval/storm/blob/fb951af7744dab086e34962e9bc6fe878e145f83/knowledge_storm/storm_wiki/modules/knowledge_curation.py#L48-L72)组织访谈。本实验采用明确停止的选择，将过去和当下分开输入，去掉预设采访身份与必答题目。见 [MIT 许可](https://github.com/stanford-oval/storm/blob/fb951af7744dab086e34962e9bc6fe878e145f83/LICENSE)。

两项均为阅读源码后的独立实现，没有复制第三方代码、提示词或引入运行依赖。后续按[成长路线](AUTONOMY_ROADMAP.md)检验新证据能否让一个未完的问题继续、暂缓、放弃或修正。
