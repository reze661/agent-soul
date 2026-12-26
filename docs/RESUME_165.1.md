# 165.1 · 暂停约定、原话与遗忘确认

本版修复三处能在 [165](RESUME_165.md) 复现的问题。插件版本为 `1.2.0-dev.165.1`，状态协议保持 161。沿用已有授权开关、存储格式、MIT 许可和第三方声明，没有增加运行依赖。

## 从用户操作核对结果

1. 在日程里暂停一条同时被整理为事实的约定。开启没有近期对话的新一轮私聊，查询主题。对应的同源同文摘录不再进入聊天提示词。其他来源的同文事实和同条消息里的独立偏好仍可召回。选择沿用后恢复。详情见[日程说明](NOTEBOOK.md)。
2. 在首页查看有过人工纠正的原话。“你说过”保留原文并提示后来有纠正。点开可核对原话和待核实的新说法。最近动态仍分别按原话和纠正的实际日期展示。
3. 同一条消息记下两件事，纠正第一件，从第二件发起遗忘。预览和复核都要列出第一件的原话、纠正、时间。最终提交前再提示将一并遗忘的纠正。返回时记录不变，确认后只让这条来源及其派生内容失效。
4. [逐人复核](GROUP_SOCIAL.md)新增主动调度回归。少一人同意或发送前撤销时，模拟发送次数为零。全员同意后仅可占用一次，回执不明时不重试。重启保留已经提交且重新核对有效的决定，旧票据失效。暂停期间允许查看、拒绝和撤销。

## 隔离验收

按 [DSH 运行说明](DSH_RUNTIME.md) 准备独立的测试宿主和浏览器。从源码根目录运行，输出使用仓库外的新绝对路径。测试仅需合成数据、内存发送桩和本机回环服务。

```sh
npm run check
node scripts/preview_dsh.mjs <离线首页.html> --workspace
node scripts/workspace_ui_test.cjs <离线首页.html> <Chromium> <截图目录>
node scripts/build_dsh.mjs <构建目录>
node --no-warnings scripts/plugin_test.mjs <构建目录>/dsh-agent-soul-1.2.0-dev.165.1.tgz
node --no-warnings scripts/onebot_ws_test.mjs <构建目录>/package
node --no-warnings scripts/owner_agenda_test.mjs <构建目录>/package
node --no-warnings scripts/share_review_test.mjs <构建目录>/package
node --no-warnings scripts/share_review_runtime_test.mjs <构建目录>/package
node --no-warnings scripts/dsh_host_test.cjs <构建目录>/package <隔离宿主目录> <Chromium>
```

页面遗忘不会删除平台聊天或历史备份。若主库和独立标记同时回滚，仍需离线对账。离线演示不提供写入，实际切换前还需单独验证账号、服务、迁移与回退。
