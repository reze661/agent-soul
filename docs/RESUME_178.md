# 178 · 小鱼的工作台

沿着 176 的作品与 177 的窗口边界再往前一步。这个版本让她在一个明确授权、全新、隔离的目录里做一件可以重跑的小工具。材料仍是虚构的，两组数字代表两艘纸船的用时。工作台会比较平均数和中位数，告诉你哪一组在当前指标下更快，也会把计算过程写成一个可离线打开的页面。

## 先看一遍

先在仓库根目录运行专项测试：

\`\`\`sh
node --no-warnings scripts/autonomy_studio_test.mjs
\`\`\`

再给命令一个尚不存在的绝对目录。目录的直接父目录必须已经存在，演示只会新建这个目录，并且只写两个文件。

\`\`\`sh
node --no-warnings scripts/autonomy_studio_demo.mjs C:\\work\\studio-demo
node --no-warnings scripts/autonomy_studio_browser.mjs C:\\work\\studio-demo C:\\work\\studio-shots
\`\`\`

浏览器检查会创建一个单独的截图目录。它用离线 Chromium 新建独立上下文，在 1366、1040、840、661、660、390 和 320 像素检查封面、两种统计口径、输入校验、重置、重算、横向溢出和外部请求。打开的页面是《小鱼的工作台.html》，结果摘要是 \`studio-report.json\`。页面中的数字只留在当前页面，刷新会回到初始材料。

初始材料是青叶号 \`[8,9,10,11,42]\` 秒和橘子号 \`[12,13,14,15,16]\` 秒。平均数分别为 16 和 14，中位数分别为 10 和 14。平均数会被 42 秒的异常一趟拉高，所以两种算法给出的较快一方不同。页面也允许输入新的 1 至 32 个整数，范围为 0 到 1,000,000。输入不会作为脚本执行，也不会触发网络请求。

## 工作区的边界

[studio.mjs](../packages/autonomy/studio.mjs)只接受 \`origin: "synthetic"\`、合成空间身份、固定工具名和两组数字。请求、授权、路径和材料都会先校验，材料在写入前复制，指纹绑定空间、工具和两组输入。目录必须是仓库外的新目录，直接父目录已存在，目录名拒绝控制字符、尾随点空格、设备名、路径逃逸、UNC 路径和符号链接。写入使用独占创建、单链接文件和逐文件摘要校验。它不会执行输入中的命令、脚本或路径。

第一次写入只留下 \`studio-report.json\`。完成时再写入页面，结束时目录恰好只有这两个文件。中途取消、时钟回拨、授权过期、目录被替换、硬链接、入侵文件、内容被改动或父目录被重定向都会停止，并且只清理本次仍能核对身份的文件。无法确认归属时保留现场并报告 \`unrecognised-entries\`，不碰邻近文件。重跑要求新目录，已存在的目录不会覆盖。验证会重新计算报告和页面，不信任目录自己带来的哈希。

这次工作区没有连接 \`space.mjs\`，也没有真实桌面、宿主、网络、下载、浏览器接管、账号或记忆写入。178 提供的是受控的纯能力和离线回放。179 可以在它的结果上增加“先自己判断，缺证据再问其他 AI”的隔离实验。

## 复用的核心函数

\`\`\`js
import { compareTrials } from './packages/autonomy/studio.mjs'
const result = compareTrials([8,9,10,11,42], [12,13,14,15,16])
\`\`\`

返回值保留精确整数总和，并同时给出 \`mean\`、\`median\`、两种差值和每种口径的 \`faster\`。不会因为页面显示四位小数而改变比较结果。演示脚本的 \`studioExample()\`、\`demonstrate(directory)\` 可供下一版复用。工作区只接受这一种示例工具，扩展工具要另行设计和验收。

## 已验证的范围

专项 Node 测试覆盖材料边界、空组、非整数、稀疏数组、伪造属性、输入 getter、空间身份、路径逃逸、已有目录、取消、回拨、过期、入侵文件、篡改、硬链接、符号链接、替换目录、重启重跑、一致输出和无网络。页面测试覆盖七种屏宽、离线上下文、外部请求拦截、封面图、平均数与中位数切换、异常输入、33 个点、重置和没有横向溢出。

本轮借鉴了固定版本的 Playwright 与 Node.js 行为，未复制代码、未引入依赖。Playwright 1.52.0 的 \`BrowserContext\` 在源码中把离线状态作为上下文能力，浏览器上下文基础测试核对了新建和关闭语义。作者为 Microsoft 与早期 Google 贡献者，[Apache-2.0 许可](https://github.com/microsoft/playwright/blob/v1.52.0/LICENSE)，参考了[上下文源码](https://github.com/microsoft/playwright/blob/v1.52.0/packages/playwright-core/src/server/browserContext.ts#L211-L255)和[上下文基础测试](https://github.com/microsoft/playwright/blob/v1.52.0/tests/library/browsercontext-basic.spec.ts#L20-L29)。Node.js 22.13.0 的 \`mkdtempSync\`、\`writeFileSync\` 和 \`mkdirSync\` 行为来自 Node.js contributors，[Node.js MIT 许可](https://github.com/nodejs/node/blob/v22.13.0/LICENSE)，参考了[临时目录源码](https://github.com/nodejs/node/blob/v22.13.0/lib/fs.js#L2852-L2864)、[写文件源码](https://github.com/nodejs/node/blob/v22.13.0/lib/fs.js#L2252-L2269)和[目录测试](https://github.com/nodejs/node/blob/v22.13.0/test/parallel/test-fs-mkdir.js#L62-L116)。

本地专用封面仍是现有的 Q 版蓝发鲸鱼娘晚霞手账原图。没有为这版生成新的私人图片。
