# 175 · 小鱼看见了什么？

沿着 [174 的只读检索](RESUME_174.md) 再往前一步。看到一个视频标题，能不能说看过了？听到两声响，能不能把屏幕上的一句话也算成亲耳听见？这次用原创短片《窗边的八秒钟》把几件事拆开试。

**只在离线环境重放。** 这里有一段可以播放的短片、一条单独合成的声音轨道和两组独立模型盲测记录。运行脚本会重新分析这条音轨、核对引文并读写临时合成空间。画面描述和盲测回答来自先前的实验，重放时没有调用视觉、语音或对话模型。开发插件仍为 dev.168，日常版仍为 138，六组导航和 29 个子页保持原样。

## 先自己看一遍

使用 Node.js 22.13 或更高版本，推荐 24。在仓库根目录运行，最后一个参数换成尚不存在的目录名。

```sh
npm run demo:video -- video-demo
```

用浏览器打开新目录里的《小鱼看见了什么.html》，同目录的 `video-report.json` 留作核对。先看杯子倒下前后的动作，再单独开关字幕和弹幕。试着把声音关掉，看看哪些判断仍有依据。

页面里的「夹个书签」只在当前浏览器保存这条短片的播放位置，可以取消。它和下面合成空间里的视频收藏各自独立。页面没有调用模型，也不会把用户的选择写入合成空间。

原片为 960 × 540、24 帧每秒的无声 WebM，共 192 帧。播放页另行同步 WAV 和文字。复现动画时，把[绘制脚本](../scripts/fixtures/window175-source/draw.cjs)和[封装脚本](../scripts/fixtures/window175-source/build.cjs)放到一个空目录，用能加载 sharp 0.35.6 的 Node.js 24 运行 `node build.cjs`。它会生成 `sunset-cat.webm` 并逐帧解码验证。普通回放不需要 sharp。原片或音轨字节发生变化时，脚本会停止沿用旧的盲测记录。

盲测分两路。一组只收到字幕、弹幕和普通评论。另一组只看到从[原片](../scripts/fixtures/window175.webm)解码的八张画面，抽样时间依次为 800、2750、3167、3458、3667、3958、4583 和 7200 毫秒。这些画面没有叠字。两边独立作答，比较时保留各自当时能得到的材料。一次短片实验无法代表对任意视频的理解能力。

| 来自哪里 | 能回到哪里核对 | 还不能断定什么 |
| --- | --- | --- |
| 画面 | 原片的取样位置和当时的画面标注 | 动作背后的意图、说过的话 |
| 声音 | 单声道 PCM 采样中出现短促响动的位置和峰值 | 仅凭峰值无法识别声源或说话人 |
| 字幕 | 「我什么都没干。」及其显示区间 | 有谁真的说过这句话 |
| 弹幕 | 「是狗干的！」出现的播放时段 | 这句话描述的事确实发生过 |
| 普通评论 | 「我猜是风吹的。」这条原文 | 它对应某一帧或某个播放时刻 |

[拟音和检测脚本](../scripts/video175_sound.mjs) 先合成八秒、16 kHz、16 位的单声道 WAV。检测时每毫秒计算一次绝对峰值和均方根，找到两次响动的起点，分别为 3917 和 4167 毫秒。把同样的声音挪到别处，检测位置应跟着变。把采样全部清零，应得到空列表。这个样本没有配音，检测器也没有做语音识别。

## 引文和收藏分开

[合成空间](../packages/autonomy/space.mjs) 启用后，还要单独打开视频权限。下面假设调用方已经准备好一份合成材料 `input`、与之匹配的授权 `grant` 和模拟时间 `now()`。

```js
space.setVideo({enabled:true, limit:2, allowBookmarks:false}, now())
const item = space.observeVideo(input, grant, now())
const ticket = space.takeVideo(item.id, now())
if (ticket.status === 'issued') {
  space.finishVideo(ticket.token, {decision:'pass'}, now())
}
```

1. [材料校验](../packages/autonomy/video-evidence.mjs) 把空间身份、有效期和整份材料的指纹绑定在一起。只接收合成材料。B 站搜索、推荐、热门和抖音状态均使用虚构回包核对页面身份与标题。只有标题时返回 `title-only`，不花判断次数。这里没有平台登录、下载或抓取。
2. 画面必须附视频摘要，声音必须附音轨摘要。定时材料以毫秒记录起止，普通评论的两端都为 `null`。摘要能检查材料是否换过，画面标注的准确性仍需对照原片。缺少某条轨道就保持缺失。
3. [视频记录](../packages/autonomy/video.mjs) 在领取时计一次用量。判断请求只给规则、标题、时长和分轨材料。答复可以选择 `pass`，也可以选择 `note` 并给出一到十处引文。逐条核对编号、类别、起止位置和连续原文。改换来源、伪造时间、重复引用同一编号或夹带操作都会被拒绝。取到的票据最多保留 120 秒。
4. 记下引文后，收藏仍为空。另行开启 `allowBookmarks` 并显式调用 `space.bookmarkVideo(id, true, now())` 才会记住本地书签，传入 `false` 可以取消。它只指向当前空间里的这一版材料。判断答复不能替调用方收藏，也没有点赞、发布或私信的入口。
5. 暂停后，先前未完成的答复不能再写回。修订替换、到期或 `space.withdrawVideo(ref, revision, now())` 撤回会一并移除旧版材料、引文和收藏。已撤回的同版材料不能重新导入。独立导出的演示和报告不随库内撤回而删除。

## 复查和下一步

```sh
node --no-warnings scripts/video175_sound_test.mjs
node --no-warnings scripts/autonomy_video_test.mjs
node --no-warnings scripts/autonomy_video_demo_test.mjs
```

专项测试包括静音和移动响声、跨空间误用、两个连接同时领取、关库重开、错引轨道、撤回后迟到的答复，以及视频记录与进行中的检索互不干扰。视频材料未自动进入普通见闻、问题复核或聊天。

[176](AUTONOMY_ROADMAP.md) 再试着让她比较两份材料，留下自己的作品，决定什么时候愿意讲给别人听。要单独验证忙时不打扰、隔天能追到出处、撤回后不再引用。私人收藏本身不授予分享权限。

## 参考与署名

- Mozilla vtt.js，Andreas Gal、Rick Eyre、David Humphrey 等[贡献者](https://github.com/mozilla/vtt.js/blob/42ca104e8845bfc4485e8579d62cac6feaa00de9/AUTHORS)，[Apache-2.0 许可](https://github.com/mozilla/vtt.js/blob/42ca104e8845bfc4485e8579d62cac6feaa00de9/LICENSE)。参考[字幕起止时间的解析](https://github.com/mozilla/vtt.js/blob/42ca104e8845bfc4485e8579d62cac6feaa00de9/lib/vtt.js#L286-L304)。本版只处理演示用的简单字幕，未实现完整的 WebVTT 规范。
- DPlayer，DIYgod 及贡献者，[MIT 许可](https://github.com/DIYgod/DPlayer/blob/3d9940adc7dd3c085ee1d1ed1c20e034bc52765d/LICENSE)。参考[弹幕的播放时机](https://github.com/DIYgod/DPlayer/blob/3d9940adc7dd3c085ee1d1ed1c20e034bc52765d/src/js/danmaku.js#L117-L128)与[字幕显示](https://github.com/DIYgod/DPlayer/blob/3d9940adc7dd3c085ee1d1ed1c20e034bc52765d/src/js/subtitle.js#L16-L27)，将两种文字分开控制。

以上链接指向所查阅的固定版本。两个项目仅作设计参考，未复制代码、引入播放器依赖或接入网络收发接口。
