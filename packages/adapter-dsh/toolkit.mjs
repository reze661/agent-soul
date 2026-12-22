/**
 * toolkit.mjs —— `defineTool` 的取法（照 dsh-tieba-dive/lib/toolkit.mjs 的做法）
 *
 * 坑（12-06 装机时实测）：
 *  1. 宿主不一定把 `dsh-tools` / `@deepseek-ai/dsh-tools` 暴露成能 import 的依赖。
 *     草案里写的是 `import { defineTool } from '@deepseek-ai/dsh-tools'`，
 *     一装就 `ERR_MODULE_NOT_FOUND`，整行插件激活失败。
 *  2. 新版宿主要求每个工具声明 `output { schema, render }`，缺 render 会注册失败。
 *  3. 宿主原生 defineTool 会把「参数映射」转成 JSON Schema；兜底路径得自己转，
 *     否则模型调用时报 `Invalid schema ... got 'type: null'`。
 */
let base = (spec) => spec
let usingHost = false

try {
	const m = await import('dsh-tools')
	if (typeof m.defineTool === 'function') { base = m.defineTool; usingHost = true }
} catch { /* 宿主没给，就用本地那份 */ }

export const textOutput = {
	schema: { type: 'object', properties: {}, additionalProperties: true },
	render: (_args, value) => [{
		type: 'text',
		text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
	}],
}

/** 参数映射 → JSON Schema（宿主原生那层转换的等价物） */
export function toJsonSchema(params) {
	if (!params) return { type: 'object', properties: {}, required: [] }
	if (params.type === 'object') return params
	const props = {}
	const required = []
	for (const [key, val] of Object.entries(params)) {
		if (!val || typeof val !== 'object') continue
		const { required: isRequired, ...schema } = val
		props[key] = schema
		if (isRequired === true) required.push(key)
	}
	return { type: 'object', properties: props, required, additionalProperties: false }
}

export function defineTool(spec) {
	const out = spec.output ?? {}
	const output = { render: textOutput.render, ...out }
	if (!output.schema) output.schema = textOutput.schema
	if (usingHost) return base({ ...spec, output })
	return { ...spec, output, parameters: toJsonSchema(spec.parameters) }
}