# 182 · 小鱼读到哪里了

起点为 181 的 `898b51e`。本轮只做隔离实验。检索材料全部虚构，只有注入的模拟传输。独立会话事先作出一次两阶段选择，程序重放编号。没有给模型联网权，没有连接账号、消息、记忆库、日常 138 或开发插件 dev.168。

## 从可见结果验收

在 Node 24 仓库根目录执行。最后一条需要新目录，省略参数时会在临时目录下生成。直接打开其中的《小鱼读到哪里了.html》，可切换四条独立记录并展开出处。原图来自 `packages/companion-ui/chibi.png`。

```sh
node --no-warnings scripts/search_choice_test.mjs
node --no-warnings scripts/search_choice_blackbox.mjs
node --no-warnings scripts/search_choice_replay.mjs ./replay-182
```

| 当时的决定 | 实际调用合成传输 | 重新启动后可见 |
| --- | ---: | --- |
| 不查 | 0 | 没有来源。不能推断没有相关资料 |
| 只看标题 | 1 | 三个标题，零段摘要 |
| 查光污染，打开第二项 | 2 | 两个标题加一段摘要摘录 |
| 另一条记录先读后撤回 | 2 | 仍有历史计数，重读新增零次，来源为空 |

第三行来自一次独立选择。只给一个虚构清晨和四个核准词，先得到编号 3，随后只给三条虚构标题，得到编号 2。材料中的一次鸟叫无法证明光照与时间有因果关系。另三行是脚本对照。单次选择也无法说明稳定偏好。导出器仅为本期固定样本设计，换数据须重新核对文字。

## 实现和失效范围

- [选择模块](../packages/autonomy/search-choice.mjs)仅允许 181 预设词和匹配的来源。菜单快照冻结，模型只能交回整数或 null。选词、选标题和传输共用一个期限。只调用 [181 的 replayPublicSearch](../packages/autonomy/public-search.mjs)，没有真实网络后备路径。传输由可信测试方提供。来源内容按文本处理，标题的 quote 不能冒充摘要。
- 可信宿主提供仓库外的本地绝对目录和唯一 id。用单独的 SQLite 文件先认领，一旦占用，重复运行返回 rejected、零请求，不覆盖历史。进行中或异常退出的未发布尝试，读取只给 error 和空来源。撤回反复执行有效，迟到结果不能重新写入。复用已有的 [owner-retention](../packages/core-memoryd/owner-retention.mjs) 核对代次。单独回退旧库会拒读，整个目录与代次同时回退仍无法识别。丢失代次或写到一半需离线核查。
- 传输前持久化记数并复核总期限。最后一次核准与同步进入注入的 send 受 SQLite 写锁保护。读取任一请求字段、重入本模块、同步返回或抛错时立即解锁，不持锁等待异步结果。合成传输若要同步联动另一写入者，须先读取请求字段。任意回调若在读取字段前同步等待另一进程取得同一把锁，另一进程可能繁忙超时。传输已经开始后，撤回无法追回已发请求。突然断电恰好发生在持久化计数与进入回调之间，计数可能多一笔。独立测试从传输入口另行计数。
- [手记生成器](../scripts/search_choice_replay.mjs)在独立进程撤回，再启动两个进程重读并逐项对照，仅从此时的受限投影生成页面。虚构编号不提供真实论文链接。撤回不能远程清除已导出的静态副本。受限投影是实验内部依据，不能直接充当对话分享许可。

## 互审与修正

初版联合候选 `136d30f` 的黑盒和首批 45 组独立反例均通过。进一步检查定位三个缺口。

1. 在确认撤回前后切换进程，旧实现可能在回执后才进入第一或第二次传输。加入最终同步准入保护，保留本地时序回归。另验证等待超时、同编号竞争、进程强停、回调内撤回和回滚。
2. 初版回放在撤回之后仍拿旧对象写页面。改为不同编号分开演示，只读取撤回后的当前投影，导出前断言被撤回的专用标题和摘录均不在 HTML 或 JSON 内。
3. 初版黑盒无法识别额外请求。保留 B 的 Git 历史和交互契约，改成静态导入真实模块，移除自动替身。改用虚构条目，逐请求验证方法、参数、编号、深度和哈希。覆盖取消、撤回、超时分别发生在四个阶段的十二种迟到结果。额外请求对照必须失败。

## 复用和许可

- 复用本仓 MIT 的 181 离线检索、代次检查、原插画和手记风格。保留反重力在 `3255be6` 提交的工作来源。
- 对照 Node.js 贡献者的 [AbortController 实现](https://github.com/nodejs/node/blob/v24.11.0/lib/internal/abort_controller.js) 和 [许可](https://github.com/nodejs/node/blob/v24.11.0/LICENSE)，参考中止传播与清理。对照 Matteo Collina 和 Undici 贡献者的 [模拟分发](https://github.com/nodejs/undici/blob/v6.28.0/lib/mock/mock-utils.js) 与 [MIT 许可](https://github.com/nodejs/undici/blob/v6.28.0/LICENSE)，将观察点放在实际传输入口。
- 参考 W3C WAI 的 [APG 标签切换示例](https://github.com/w3c/aria-practices/blob/main/content/patterns/tabs/examples/js/tabs-automatic.js) 与 [W3C 软件和文档许可](https://github.com/w3c/aria-practices/blob/main/LICENSE.md)，键盘左右键、Home、End 可切换，焦点与可见状态一致。未复制上游实现，未新增依赖。
