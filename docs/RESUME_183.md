# 183 · 第二天还会说起吗

基于 integration/182 的 `5093d0a`。这个隔离实验把昨日的选择和今日是否愿意分享分开。日期由演示调用方模拟，进程确实退出、重开；没有常驻模型、定时任务、联网、发送、真实账号或日常接线。手记展示五组预设对照。不能据此认定她已产生长期兴趣，也不能把一次“继续”说成执行了新的搜索。

## 复现

在仓库根目录用 Node 24 运行。最后的命令使用新的输出目录。打开《第二天还会说起吗.html》，切换四个条件，按空格也可切换。有一份 choice-return.json 可核对每一次本机预览。

```sh
node --no-warnings scripts/search_choice_test.mjs
node --no-warnings scripts/search_choice_blackbox.mjs
node --no-warnings scripts/choice_return_test.mjs
node --no-warnings scripts/choice_return_demo.mjs ../demo-183
```

第一进程使用 182 的离线注入传输做五次合成阅读。第二进程决定是否继续、暂放、放下以及分享范围。第三进程撤掉其中一项，第四进程逐条试遍 16 个条件组合。80 次核对中，两条记录在四项全部满足时各产生一次预览，另外 78 次都只返回 silent。标题只提供标题，读过的引言只显示短摘录。私藏、放下、已撤回三组从未给出正文。脚本只导出这组虚构测试用的结果，不能用于导出个人资料。离线页上的开关切换已经测得的状态，静态页面自身不具备撤销外部副本的能力。

## 接口和边界

- [接续模块](../packages/autonomy/choice-return.mjs)只读 [182 的投影](../packages/autonomy/search-choice.mjs)。`decideReturn` 只给当轮的编号、深度、标题及可能存在的摘录，得到一个编号、continue / hold / drop 和 private / on_request。每个目录下同一 id 只能抢占一次。无来源、仅跳过或失败的尝试不能成为新事件，崩溃或无效决定不自动重试。
- `choice-return.sqlite` 只存编号、枚举、键与校验值。原始 id、问句、链接、标题和正文不会复制进去。`readReturn` 是内部记录接口，不直接给聊天。读取时重新绑定同一目录、同一投影和决定。单独恢复旧库会触发代次检查，整个目录连代次一起回退仍需外部核查。
- 初版通过独立的 31 项黑盒后，追加时序测试复现了撤回已经完成、旧材料才进入决定回调的错误。改用同步 `withCurrentChoice` 交接。进入回调、实际首次读取、决定提交和预览都重新核对，返回后再读回调输入也不给材料。已交给调用者的拷贝无法追收。SQLite 在同步准入前取写锁，读取字段、重入或同步返回时释放。回调在第一次读取前不要同步等待另一进程取得同一锁。没有持锁等待异步结果。
- `previewReturn` 只接受可信宿主提供的同步、无副作用的 current 函数，可多次读取当下状态。被问、空闲、明确允许、当下愿意四项严格为真，并且当时选择被问时可讲、没有放下、原始来源仍有效才生成本机预览。途中忙闲或许可改变、未决异步授权或撤回均应沉默。交付边界是最后一次同步检查。本机预览不等于外发授权。
- [回归](../scripts/choice_return_test.mjs)覆盖同编号双进程、突然退出、超时迟到、标题不能冒充引言、交错撤回、异步延迟首次读取、上锁时撤回、许可变化和重启。独立反例及执行记录随这批本机验收资料保存。

## 开源依据

在实现前复核 LangChain, Inc. 的 [LangGraph SqliteSaver](https://github.com/langchain-ai/langgraph/blob/main/libs/checkpoint-sqlite/langgraph/checkpoint/sqlite/__init__.py) 及 [MIT 许可](https://github.com/langchain-ai/langgraph/blob/main/LICENSE)，对照线程与检查点归属以及删除关联。沿用本仓 MIT 的 182 受限读取、SQLite 代次、181 的分享条件和手记样式。181 日签绑定独立问题表和时钟，不能把检索编号直接当作日签。这里仅存单次决定，每次从仍有效的来源找回内容。没有移植上游代码或引入新依赖。

下一步建议把已有问题与新证据真正接起来，允许反例使她改写、暂缓或放下旧问题。先做无指定结论的合成对照，再评估是否接入原手账“日常”。
