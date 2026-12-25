# 161 · 纠正写入内核与回忆覆盖层

161 完成了上一阶段留下的安全写入内核。默认配置仍然关闭纠正写入，现有首页继续保持草稿和来源复核模式。需要显式打开 `notebook.allowCorrections`，并在可信宿主进程中提供独立的 `AGENT_SOUL_CORRECTION_KEY`，状态才会公布 `notebookApply`。

## 实现范围

- `owner-writer.mjs` 在当前主人租约内使用 `BEGIN IMMEDIATE` 重查来源、交接、权限和复核摘要。原始记忆、原话、证据和向量不会被覆盖。
- `owner_corrections` 只保存独立的替换文字、创建时间和版本。`memory_events` 只记录无正文的 `correct` 审计动作。来源撤回或遗忘时覆盖层一起清理。
- `owner-store.mjs` 只对原生授权专库叠加有效覆盖层。覆盖文字在召回中标记为待核实。版本不符、时间越界或内容损坏时整条记忆跳过，避免回退到未经纠正的原文。
- `runtime.mjs` 与 `index.mjs` 提供受回环同源保护的应用接口。查看密钥和纠正密钥都要通过恒时比较。来源复核收据只在内存中保留两分钟，运行修订、租约或引用变化都会使它失效。
- 纠正请求上限为 4 KiB，替换文字仍限制为 2 至 240 个 UTF-16 单元的单行安全文本。应用接口不会把替换内容写入日志、审计理由或错误响应。

## 验证

```sh
node scripts/privacy_check.mjs
node scripts/owner_correction_test.mjs
node scripts/owner_correction_write_test.mjs
node scripts/owner_correction_runtime_test.mjs
node scripts/notebook_runtime_test.mjs
node scripts/owner_writer_test.mjs
node scripts/owner_migration_test.mjs
node scripts/build_dsh.mjs <新构建目录>
```

完整 `check` 回归覆盖 135 个语法文件，并通过了只读面板、旧库迁移、租约恢复、OneBot、插件宿主和新增长期回忆覆盖层测试。测试均使用合成数据和临时目录，不连接真实 QQ，不读取生产配置。

## 后续

首页还没有默认提交按钮。下一步可以在人工确认产品交互后，把双密钥和二次来源复核接入 UI，并继续保持未配置时的只读行为。任何真实账号启用前都应先在隔离数据目录验证撤回、并发变更和停止流程。
