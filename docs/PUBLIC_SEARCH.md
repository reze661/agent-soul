# 181 · 搜到标题以后，还要不要打开一条

[公开检索器](../packages/autonomy/public-search.mjs)单独运行，使用 Node 内置模块。174 的本机合成回放保留原样。公开检索没有接到日常宿主、聊天、私人笔记、账号、付费服务或自动唤醒。

## 运行

想自己临时查一次，可以在仓库根目录运行 `node scripts/public_search_prompt.mjs`。输入 1 选中文维基百科，或 2 选 Europe PMC。核对即将发出的公开词后输入 `y`，再按编号选一项。停在标题处直接回车即可。这个交互入口每次单独确认，不调用模型，不保存查询文件。

在仓库根目录用 Node.js 24 运行。前两行完全离线。后续命令各自独立，只有指定 `--live` 才会联网。输出目录需要尚未存在，省略 `--out` 时只打印 JSON。

```sh
node scripts/public_search_test.mjs
node scripts/public_search_demo.mjs
node scripts/public_search_demo.mjs --live --provider wikipedia --query 极光 --read 1 --out aurora-run
node scripts/public_search_demo.mjs --live --query birdsong
node scripts/public_search_demo.mjs --live --query birdsong --read 1 --out birdsong-run
node scripts/public_search_demo.mjs --live --query "dawn chorus" --approve-query "dawn chorus" --read 1 --out dawn-run
```

| 选择哪个来源 | 内置公开词 | 打开一条后能看到什么 |
| --- | --- | --- |
| `--provider wikipedia` | 极光、燕子、彩虹 | 中文维基百科条目引言的短摘录 |
| `--provider europepmc` 或省略来源 | `birdsong`、`bird migration`、`light pollution` | Europe PMC 开放获取论文的摘要摘录 |

每次只查选定的来源，失败后不会换站。新词必须由可信操作者核对公开性，再将同一个词逐字填写到 `--query` 和 `--approve-query`。只接受 2 至 48 个字符，限汉字、英文字母、最多四位数字和分词用的单个空格，最多七个词，禁用常见查询运算符、网址和账号标点。一次批准只对这次调用有效。**不要把模型或网页的输出同时填入这两个参数。** 单靠词形无法识别姓名、私事或隐语，任何有疑问的词都应放弃。批准的新词会出现在本机命令历史、报告和服务方的查询中，服务方也能看到访问 IP。

不传 `--read` 只看本次检索排在最前的至多三个标题。传入 1 至 3 的单个编号只打开本轮相应的一条记录。不同时间的排序可能变化。要根据当前标题再做决定，可以让可信调用方在同一次调用里选，不用重搜。

```js
import { publicSearch } from './packages/autonomy/public-search.mjs'

const control = new AbortController()
const report = await publicSearch({
  live: true, query: 'birdsong', signal: control.signal,
  select: ({titles}) => titles.find(item => /rhythm/i.test(item.title))?.n ?? null
})
console.log(report.status, report.selected)
```

`select` 只接收编号与标题副本，第二个参数是取消信号。返回 `null` 就停下，返回单个有效整数才读该条的摘录。标题和摘录都是不可信的外部材料，展示时应作为纯文本，禁止当成操作指令。示范命令的读哪一条由人事先指定，代码样例则由一个词匹配规则选择。通过模块调用中文维基百科时，显式传入 `provider:'wikipedia'` 和公开词。

## 查到了哪一步

报告文件为 `public-search.json`。`total` 是索引报告的匹配数，`sources` 只列出这一页的候选。`requests` 统计请求尝试，不能证明服务已接收。每条记录保留页面 ID 或 PMID、出处链接、编号、标题、读取时间戳及引文本地 SHA-256 值。哈希可核对误改，无法代替服务签名。

| 状态 | 可以据此说什么 |
| --- | --- |
| `off`、`rejected` | 未启用，或参数、选择不合法。选错编号时可能已经查过标题。 |
| `headline` | 只看了标题。`depth` 为 `headline`，`text` 为空，`quote` 仅为标题。 |
| `read` | 仅一项读到摘录。`depth` 为 `intro` 表示条目引言，`abstract` 表示论文摘要。`text` 与 `quote` 记录同一段原文。没有读取整页或论文正文。 |
| `empty` | 索引有效返回零条。只能说明这次查询和筛选没有匹配。 |
| `missing` | 已选条目失效、查无记录或缺少引言或摘要。保留标题。 |
| `error` | 网络、服务、格式或条目核对失败。不能推断零结果。 |
| `timeout`、`revoked` | 整轮超时或取消。结果不保留候选和摘录。 |

实测“极光”有 1,938 条匹配，前三个标题为“极光”“極光幣”“极光行动”。脚本指定第 1 条，留下“極光，是一種等離子體現象”。引文节选自中文维基百科编者的[《极光》第 96160044 版](https://zh.wikipedia.org/w/index.php?curid=36214&oldid=96160044)，仅取开头短句并合并空白，依 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 提供。另两个标题没有正文证据。

`birdsong` 有 74 条匹配，第 1 项为[一篇研究鸟鸣节奏的论文](https://europepmc.org/article/MED/43023834)，摘录只说明动物节奏正受到行为学与音乐学关注。另行批准的 `dawn chorus` 有 6 条匹配，[第 1 项](https://europepmc.org/article/MED/43150559)摘要开头描述了日出前的鸟鸣。仅凭开头这句话还不能判断标题提出的影响因素。三次实测各发起 2 次 GET，各保留 3 个标题和 1 条短摘录。

## 请求边界与核对

中文维基百科使用固定的 `https://zh.wikipedia.org/w/api.php`，按 [MediaWiki 搜索文档](https://www.mediawiki.org/wiki/API:Search) 只查主命名空间，关闭搜索摘要。第二步只发送选中条目的数字页面 ID，借助 [页面信息](https://www.mediawiki.org/wiki/API:Info) 与 [TextExtracts](https://www.mediawiki.org/wiki/Extension:TextExtracts) 取纯文本引言和修订号。核对页面 ID、命名空间与标题，拒绝重定向和错误响应。请求开头约 100 个字符，本地优先截到首个足够长的短句，最多保留 32 个字符。分享摘录时一并保留原文链接、署名、修改说明与许可，参见[维基媒体开发者指南](https://foundation.wikimedia.org/wiki/Legal:Developer_app_guidelines)。按[请求标识规范](https://foundation.wikimedia.org/wiki/Policy:User-Agent_policy)，仅向这一站点附上本项目公开仓库链接作为联系页。

1. 使用 [Europe PMC REST 接口](https://europepmc.org/RestfulWebService) 的 `search` 方法，在 [官方字段指南](https://europepmc.org/doc/EBI_Europe_PMC_Web_Service_Reference.pdf#page=56) 规定的 `TITLE` 字段检索，仅限 MED 来源、开放获取且有摘要的记录。第一步只用 `lite` 元数据。第二步只凭本页的数字编号构造 `EXT_ID` 与 `SRC:MED` 检索，取一条 `core` 记录并复核编号、来源、开放状态与标题。保留的摘录来自 `abstractText`，清理少量排版标签和空白后，优先取开头完整句，最多 20 个空格分词和 180 个 UTF-16 代码单元。转载前仍需核对原文许可。
2. Europe PMC 只访问 `https://www.ebi.ac.uk/europepmc/webservices/rest/search`。两种来源共用 HTTPS GET 读取器，引用链接由编号本地生成。无重试、跳转、Cookie、登录、密钥或页面链接跟随。仅走 IPv4，解析结果含本机地址、内网或保留地址就停止。连接固定本次核过的地址，核验 TLS 主机名。拒绝压缩响应，报头上限 16 KiB，每次 JSON 正文上限 192 KiB。
3. 总时限默认 20 秒，上限 30 秒，覆盖选标题的等待。运行中可用 Ctrl+C 或调用 `control.abort()`，禁止迟到选择再发请求，并丢弃迟到结果。撤销无法收回已发出的网络请求，也不会删除以前由操作者另存的文件。调用方持有的副本需由调用方管理。
4. [离线测试](../scripts/public_search_test.mjs) 走独立的 `replayPublicSearch` 入口，注入内存响应，固定标为 `replay`。覆盖未经批准的查询、编号越界、标题误作摘要、伪造链接、地址限制、重定向、超限与截断、无结果、失效、超时和中途撤销。线上入口不接受替换网址或注入传输。

## 开源参考

对照 Max Semenik 的 MediaWiki TextExtracts [REL1_44 扩展声明](https://github.com/wikimedia/mediawiki-extensions-TextExtracts/blob/REL1_44/extension.json)，许可为 GPL-2.0-or-later。阅读了 [ApiQueryExtracts](https://github.com/wikimedia/mediawiki-extensions-TextExtracts/blob/REL1_44/includes/ApiQueryExtracts.php) 及 [testGetFirstSection、testTruncate](https://github.com/wikimedia/mediawiki-extensions-TextExtracts/blob/REL1_44/tests/phpunit/ApiQueryExtractsTest.php) 了解引言截取范围。使用公开 API，没有复制扩展源码。引文许可单独列在每条实际读取的记录中。

对照 Najko Jahn 的 rOpenSci [europepmc v0.4.3](https://github.com/ropensci/europepmc/releases/tag/v0.4.3)，[CRAN 作者和许可页面](https://cran.r-project.org/web/packages/europepmc/index.html)列出 Maëlle Salmon 为贡献者，许可证为 GPL-3。查看了 [epmc_search](https://github.com/ropensci/europepmc/blob/v0.4.3/R/epmc_search.r) 和 [epmc_details](https://github.com/ropensci/europepmc/blob/v0.4.3/R/epmc_details.r) 怎样区分列表和详细元数据，也核对了[检索测试](https://github.com/ropensci/europepmc/blob/v0.4.3/tests/testthat/test_epmc_search.r)与[单条记录测试](https://github.com/ropensci/europepmc/blob/v0.4.3/tests/testthat/test_epmc_details.r)。这里依据接口约定独立编写 Node 客户端，没有引入 R 包、复制上游代码或下载全文。
