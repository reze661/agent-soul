# 160 · 单条纠正草稿与来源复核

从 159 的完整首页打开“记忆 → 记忆内容”，在原话旁选择“预览影响 → 纠正预览 → 起草纠正”。[日记与人物印象](NOTEBOOK.md)列出了查看条件和清空时机。当前草稿只供核对，没有提交或遗忘入口。

## 维护入口

- `companion-ui/notebook.mjs` 把新说法留在当前文本框。逐项核对后才能再次请求来源。任何编辑都会重置勾选。切换页面、失去授权或检测到撤回时清空。旧客户端仍可使用 157 的查看协议和 158 的影响预览。
- `core-memoryd/owner-notebook.mjs` 在一次只读事务中复用证据筛选、200 条窗口及同源影响核验。关联不全时拒绝起草。约定到期时间、关联证据和共享心境等变化即使不影响总数，也会改变复核结果。正常续租不会打断编辑。
- `core-memoryd/owner-correction.mjs` 用当前宿主临时密钥绑定运行修订、来源、关联记录和已审核的旧资料。查看者只能核对当前材料。复核结果不是写入凭证，也不为草稿文字背书。
- `dsh-plugin/index.mjs` 和 `runtime.mjs` 共用原有的认证、同源、请求大小、查看权限、急停和卸载检查。没有新增依赖、数据库迁移或生产开关。

## 复测

在仓库根目录执行。构建使用系统 tar 和仓库外全新绝对目录。宿主与浏览器验收使用隔离的 Cordis、DSH WebServer、SlotCore、React、Playwright Core 和 Chromium，沿用[上一版验收环境](RESUME_159.md)。

```sh
npm run check
node --no-warnings scripts/onebot_ws_test.mjs
node scripts/preview_dsh.mjs agent-soul.html --workspace
node scripts/workspace_ui_test.cjs <完整首页绝对路径> <Chromium> <截图目录>
node scripts/build_dsh.mjs <新构建目录>
node --no-warnings scripts/plugin_test.mjs <新构建目录>/dsh-agent-soul-1.2.0-dev.160.tgz
node --no-warnings scripts/dsh_host_test.cjs <新构建目录>/package <隔离宿主目录> <Chromium>
```

合成库回归覆盖同批其他来源、关联记录内容改变、并发提交前后的快照、租约更换与过期、撤回、冻结副本核验和恢复后遗忘标记保留。恢复测试走受支持的恢复流程，不涵盖外部直接覆盖整个数据库。单文件示例使用虚构资料，不代表已连接真实账号。

## 继续第 44 项

单独设计人工修订的归属和写入授权。保留原话，不把人工说明当成聊天证据。后续写入须由当前租约持有者在同一事务内核对确认内容、来源、作用范围、权限和版本，测试重复提交、并发撤回、恢复及回退后再开放。整条来源遗忘会影响同源资料，不能用它代替单条纠正。
