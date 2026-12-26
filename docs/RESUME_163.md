# 163 · 纠正后逐条核对约定

如果“周六中午吃火锅”改成了“周日”，旧约定会先暂停。重新打开日程可以对照原话和新说法，再选沿用、改期或取消。一次纠正不会自行安排一次主动消息。

- [日程和来源](NOTEBOOK.md)共用主界面与设置页。离线演示用虚构记录说明关联范围，不提供真实提交能力。六组导航、29 个子页和两种封面均保留。
- 日程查看、约定复核和整条来源遗忘分别默认关闭。在已有写入方上，写操作要求独立复核、单次票据和对应密钥。仅使用同一消息的明确证据，不依赖字面相似性合并来源。
- 约定沿用原有的导入证明、主动联系、安静时段和撤回规则。改期仅限已核对的本机约定，仍不提供准点闹钟。
- 遗忘作用于主人专库的整条来源，暂停现用旧资料清单。旧副本、平台消息和外部备份不能由页面清除。保留当前独立标记，参见[恢复限制](OWNER_MIGRATION.md)。

## 隔离复测

以下测试使用临时专库、虚构账号和本机回环服务。宿主夹具和浏览器准备方式见 [DSH 运行说明](DSH_RUNTIME.md)。生成文件使用仓库外新路径。

```sh
npm run check
node scripts/preview_dsh.mjs <完整首页.html> --workspace
node scripts/workspace_ui_test.cjs <完整首页.html> <Chromium> <截图目录>
node scripts/build_dsh.mjs <新构建目录>
node --no-warnings scripts/plugin_test.mjs <新构建目录>/dsh-agent-soul-1.2.0-dev.163.tgz
node --no-warnings scripts/onebot_ws_test.mjs <新构建目录>/package
node --no-warnings scripts/owner_agenda_test.mjs <新构建目录>/package
node --no-warnings scripts/owner_correction_runtime_test.mjs <新构建目录>/package
node --no-warnings scripts/dsh_host_test.cjs <新构建目录>/package <隔离宿主目录> <Chromium>
```

复测重点包括重启后旧计划仍暂停、改期时间不符被拒、失效票据不能重放、撤回不波及同批其他来源、旧主库配旧备份仍被当前标记拒绝。未连接真实 QQ、模型或运行库。沿用仓库 MIT 许可与第三方声明，无新增运行依赖。
