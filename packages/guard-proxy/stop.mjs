/**
 * 生存刹车（阶段 1）：本地哨兵 `data/STOP` + 入站硬口令。
 *
 * 三条规矩（50 号 §4.3）：
 *   1. **不经过 LLM**：一次 existsSync / 一次字符串比较，几毫秒内出结果。
 *   2. **命中即熔断**：不调模型、不读记忆、不跑任何工具，直接回一句代码写死的"已急停"。
 *   3. **只能人工恢复**：STOP 落下后只靠人工删文件恢复；不给模型或远端开恢复口子。
 *
 * 口令是"整条消息归一化后完全相等"，不是包含匹配——防止聊天里随口提一句"急停"就误触发。
 * 口令表在 `config/autonomy-budget.json` 的 `stop.phrases`，读不到就用这里的默认值。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..', '..')

export const DEFAULT_STOP_PHRASES = Object.freeze(['急停', '/stop', '/急停', '停止一切', 'STOP'])

export function stopPath(override = null) {
	if (override) return resolve(String(override))
	const v = process.env.GUARD_PROXY_STOP_FILE ?? process.env.FISH_BRAIN_STOP_FILE
	return v !== undefined && String(v).trim() !== '' ? resolve(String(v)) : resolve(ROOT, 'data', 'STOP')
}

/** 每次现查磁盘（几百微秒），不缓存——刹车不能等 TTL。 */
export function isStopped(override = null) {
	try { return existsSync(stopPath(override)) } catch { return false }
}

/** 给 /health、/v1/brain/stop 看的状态。 */
export function stopInfo(override = null) {
	const path = stopPath(override)
	if (!existsSync(path)) return { stopped: false, path }
	let detail = null
	try { detail = JSON.parse(readFileSync(path, 'utf8')) } catch { detail = null }
	return { stopped: true, path, detail }
}

/** 写哨兵。已经存在就保留第一次的现场，不覆盖。 */
export function triggerStop(reason = 'manual', extra = {}, override = null) {
	const path = stopPath(override)
	if (existsSync(path)) return stopInfo(override)
	try {
		mkdirSync(dirname(path), { recursive: true })
		const detail = { ts: Date.now(), iso: new Date().toISOString(), reason, ...extra }
		writeFileSync(path, JSON.stringify(detail, null, 2), 'utf8')
	} catch { /* 写不下去也不能让请求挂住；下面 isStopped 仍会看到（若写成功） */ }
	return stopInfo(override)
}

/** 归一化：去空白、去末尾标点、转小写。 */
export function normalizePhrase(text) {
	return String(text ?? '')
		.trim()
		.replace(/[\s\u3000]+/g, '')
		.replace(/[。.!！?？~～]+$/g, '')
		.toLowerCase()
}

/** 整条文本是否等于某个急停口令；命中返回口令，否则 null。 */
export function matchStopPhrase(text, phrases = DEFAULT_STOP_PHRASES) {
	const list = Array.isArray(phrases) && phrases.length > 0 ? phrases : DEFAULT_STOP_PHRASES
	const t = normalizePhrase(text)
	if (t === '') return null
	for (const p of list) {
		const n = normalizePhrase(p)
		if (n !== '' && t === n) return String(p)
	}
	return null
}

/** 只取最后一条 user 消息的文字（多段 content 拼起来）。 */
export function lastUserPlainText(messages) {
	const list = Array.isArray(messages) ? messages : []
	for (let i = list.length - 1; i >= 0; i -= 1) {
		const m = list[i]
		if (String(m?.role ?? '') !== 'user') continue
		const c = m?.content
		if (typeof c === 'string') return c
		if (Array.isArray(c)) {
			return c.map((p) => (typeof p === 'string' ? p : String(p?.text ?? ''))).join(' ')
		}
		return ''
	}
	return ''
}

/** 入站消息里有没有急停口令。 */
export function matchInbound(messages, phrases = DEFAULT_STOP_PHRASES) {
	return matchStopPhrase(lastUserPlainText(messages), phrases)
}
