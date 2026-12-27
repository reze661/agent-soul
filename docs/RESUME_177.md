# 177 · 共同的桌面

接着 176 的分享选择继续。这一版没有接入桌面，也没有读取窗口。它只在合成空间里验证一件边界。如果用户明确选中一个窗口，后来撤回共享，窗口观察的迟到结果、临时缓存和转述不能回来。

## 先分清共享了什么

177 的输入是离线构造的平面记录。窗口用 windowId 区分，应用级和内容级授权各自绑定一个指纹，授权有起止时间和 revision。忙闲级只返回 busy、free 或 unknown，不会暗示应用名称或里面的文字。应用级还要核对应用标识，内容级才允许把一段合成文字交给一次隔离判断。

开启窗口能力仍需调用方显式执行。

    space.configure({enabled:true,budget:1}, now())
    space.setWindow({enabled:true,limit:2}, now())
    const grant = {
      origin:'synthetic', soulId:'synthetic-window',
      windowId:'window-crafts', revision:1, scope:'content',
      since:now(), until:now()+60_000,
      fingerprint:windowFingerprint({windowId:'window-crafts',
        app:'synthetic-notes', content:'一段经过明确选择的合成文字。'})
    }
    const selected = space.shareWindow(grant, now())
    space.observeWindow({
      origin:'synthetic', windowId:'window-crafts',
      generation:selected.generation, observedAt:now(),
      availability:'busy', app:'synthetic-notes',
      content:'一段经过明确选择的合成文字。'
    }, now())

windowView 只返回当前范围内能说的字段。windowPresence 只给出忙闲粗粒度。没有选中窗口、空间暂停、来源撤回、超过 30 秒新鲜期、授权过期和重新打开数据库时，结果都回到 unknown 或 unavailable。窗口文本不会进入普通 observations、搜索、问题复核或消息。

## 迟到结果怎么失效

每次连接各有一份内存里的窗口样本、识别票据和引用收据。数据库只保留按合成空间标识区分的来源摘要、当前选择的 receipt、revision、有效期和用量。关闭连接会清掉内存里的样本。另一个连接可以撤回当前窗口，但不会读到第一个连接的文字。换窗口必须用新的 revision，旧 generation、旧 token 和旧 citation 都会失效。暂停空间或改变窗口政策也会关闭未完成票据。撤回、换版、到期和改写 receipt 都不能留下可转述的结果。

内容判断只允许返回连续的原文片段或 pass。夹带发送、收藏、发布、点赞、私信或改动窗口的字段都会被拒绝。应用级和忙闲级不花判断次数，也不产生内容结果。

## 验收

    node --no-warnings scripts/autonomy_window_test.mjs

七组隔离用例覆盖两个独立窗口、一项共享一项未共享、两个空间、两个连接、重开、版本替换、暂停、时钟回拨、过期、新鲜期、伪造应用和内容、篡改 receipt、迟到识别结果、重复票据、错误引文以及网络拦截。测试没有启动桌面捕获、浏览器、账号或 HTTP 连接。

现阶段没有实际窗口适配器。以后接入时，适配器必须在共享动作外读取用户明确选择的窗口，传进这里的仍是经过核对的合成或脱敏记录。desktopCapturer.getSources 的固定版文档只说明窗口和屏幕来源枚举以及显示捕获请求，不改变本版的离线边界。参考 Electron v37.0.0，Electron contributors，MIT 许可，入口是 desktopCapturer 文档 https://github.com/electron/electron/blob/v37.0.0/docs/api/desktop-capturer.md 和许可证 https://github.com/electron/electron/blob/v37.0.0/LICENSE。票据取消的传播方式参考 Node.js v22.14.0 的 AbortController 实现和测试，Node.js contributors，MIT 许可，见实现 https://github.com/nodejs/node/blob/v22.14.0/lib/internal/abort_controller.js、测试 https://github.com/nodejs/node/blob/v22.14.0/test/parallel/test-abortcontroller.js 和许可证 https://github.com/nodejs/node/blob/v22.14.0/LICENSE。本版没有复制上游代码，也没有引入 Electron、Node 运行时模块或窗口捕获依赖。

## 和作品一起验证

在 176 提供的预览接口里选用 `availability: "window"`。只有本连接仍有有效的新鲜样本，才可能出现空闲预览。忙时即使外层传入空闲，也不会触发预览。撤回、重开和失去共享后，窗口通路都回到未知。运行 `node --no-warnings scripts/autonomy_day_test.mjs` 可重放跨模块实验。178 的隔离工作台只拿明确提供的合成数据。
