/**
 * 生存刹车（阶段 1）：统一预算表 + 日 token 封顶降级 + 短技术冷却。
 *
 * 配置唯一事实来源：`config/autonomy-budget.json`（可用 FISH_BRAIN_BUDGET_CONFIG 覆盖，测试用）。
 * 用量账本：`data/autonomy-budget-state.json`（可用 FISH_BRAIN_BUDGET_STATE 覆盖）。
 *
 * 两条语义（50 号 §4.3）：
 *   - 超日 token 封顶 → **自动降级为只读被动回复**：仍回聊天，但工具表只留 `level === 'read'` 的；
 *     以后长出来的主动探索 / 反思 / 主动发言，一律先看 `budgetStatus().degraded` 与 `allowOutbound()`。
 *   - 短技术冷却：同一通道两次主动外发的最小间隔（防程序抽风连发），不是假睡眠、不拦被动回复。
 *
 * 没有 Active loop 之前，这里先把"闸"和账本摆好，并暴露 /v1/brain/budget 与 outbound-gate 给后面的 QQ 直连用。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DEFAULT_STOP_PHRASES, isStopped } from './stop.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
export const ROOT = resolve(HERE, '..', '..')

export const DEFAULT_BUDGET = Object.freeze({
	version: 1,
	dailyTokens: 2_000_000,
	countCachedTokens: true,
	cooldown: { defaultMinIntervalMs: 15_000, perChannel: {} },
	stop: { phrases: [...DEFAULT_STOP_PHRASES] },
})

export function budgetConfigPath(override = null) {
	if (override) return resolve(String(override))
	const v = process.env.GUARD_PROXY_BUDGET_CONFIG ?? process.env.FISH_BRAIN_BUDGET_CONFIG
	return v !== undefined && String(v).trim() !== '' ? resolve(String(v)) : resolve(ROOT, 'config', 'autonomy-budget.json')
}

export function budgetStatePath(override = null) {
	if (override) return resolve(String(override))
	const v = process.env.GUARD_PROXY_BUDGET_STATE ?? process.env.FISH_BRAIN_BUDGET_STATE
	return v !== undefined && String(v).trim() !== '' ? resolve(String(v)) : resolve(ROOT, 'data', 'autonomy-budget-state.json')
}

/** 读预算表（每次现读——文件很小，改完下一轮就生效；读不到/坏了回默认值，不让刹车把服务搞挂）。 */
export function loadBudgetConfig(opts = {}) {
	let file = {}
	try { file = JSON.parse(readFileSync(budgetConfigPath(opts.configPath), 'utf8')) } catch { file = {} }
	const daily = Number(file?.dailyTokens)
	const cooldown = file?.cooldown && typeof file.cooldown === 'object' ? file.cooldown : {}
	const perChannel = cooldown.perChannel && typeof cooldown.perChannel === 'object' ? cooldown.perChannel : {}
	const phrases = Array.isArray(file?.stop?.phrases) && file.stop.phrases.length > 0 ? file.stop.phrases : DEFAULT_STOP_PHRASES
	return {
		version: Number(file?.version) || 1,
		dailyTokens: Number.isFinite(daily) && daily > 0 ? daily : DEFAULT_BUDGET.dailyTokens,
		countCachedTokens: file?.countCachedTokens !== false,
		cooldown: {
			defaultMinIntervalMs: Math.max(0, Number(cooldown.defaultMinIntervalMs) || DEFAULT_BUDGET.cooldown.defaultMinIntervalMs),
			perChannel,
		},
		stop: { phrases },
	}
}

/** Asia/Shanghai 的 YYYY-MM-DD（预算按北京时间的自然日算）。 */
export function dayKey(now = Date.now()) {
	return new Date(now + 8 * 3600_000).toISOString().slice(0, 10)
}

const emptyState = (day) => ({
	day,
	totals: { promptTokens: 0, cachedTokens: 0, completionTokens: 0, totalTokens: 0, effectiveTokens: 0 },
	calls: 0,
	degradedAt: null,
	lastOutbound: {},
})

function num(v) {
	const n = Number(v)
	return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
}

/** 读当天账本；跨天自动清零用量，但保留 lastOutbound（冷却不因跨零点失效）。 */
export function readBudgetState(now = Date.now(), opts = {}) {
	const path = budgetStatePath(opts.statePath)
	let st = null
	try { st = JSON.parse(readFileSync(path, 'utf8')) } catch { st = null }
	const day = dayKey(now)
	if (st === null || typeof st !== 'object' || st.day !== day) {
		const fresh = emptyState(day)
		if (st !== null && st !== undefined && typeof st.lastOutbound === 'object' && st.lastOutbound !== null) {
			fresh.lastOutbound = st.lastOutbound
		}
		return fresh
	}
	return {
		day: st.day,
		totals: {
			promptTokens: num(st.totals?.promptTokens),
			cachedTokens: num(st.totals?.cachedTokens),
			completionTokens: num(st.totals?.completionTokens),
			totalTokens: num(st.totals?.totalTokens),
			effectiveTokens: st.totals?.effectiveTokens !== undefined
				? num(st.totals?.effectiveTokens)
				: Math.max(0, num(st.totals?.totalTokens) - num(st.totals?.cachedTokens)),
		},
		calls: num(st.calls),
		degradedAt: st.degradedAt ?? null,
		lastOutbound: st.lastOutbound && typeof st.lastOutbound === 'object' ? st.lastOutbound : {},
	}
}

function writeBudgetState(state, opts = {}) {
	const path = budgetStatePath(opts.statePath)
	mkdirSync(dirname(path), { recursive: true })
	const tmp = `${path}.${process.pid}.tmp`
	writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8')
	renameSync(tmp, path)
}

/** 当前预算状态（只读，别改账本）。 */
export function budgetStatus(now = Date.now(), opts = {}) {
	const cfg = loadBudgetConfig(opts)
	const st = readBudgetState(now, opts)
	const used = cfg.countCachedTokens ? st.totals.totalTokens : st.totals.effectiveTokens
	const over = Number(cfg.dailyTokens) > 0 && used >= cfg.dailyTokens
	return {
		day: st.day,
		used,
		cap: cfg.dailyTokens,
		remaining: Math.max(0, cfg.dailyTokens - used),
		degraded: over,
		countCachedTokens: cfg.countCachedTokens,
		rawTotalTokens: st.totals.totalTokens,
		cachedTokens: st.totals.cachedTokens,
		calls: st.calls,
		totals: st.totals,
		statePath: budgetStatePath(opts.statePath),
	}
}

/** 把一次（或一轮多跳累加的）usage 记进当天账本；返回最新状态。 */
export function recordUsage(usage, now = Date.now(), opts = {}) {
	if (usage === null || usage === undefined || typeof usage !== 'object') return null
	const prompt = num(usage.prompt_tokens ?? usage.input_tokens)
	const cached = Math.min(prompt, num(usage.prompt_tokens_details?.cached_tokens ?? usage.prompt_cache_hit_tokens))
	const completion = num(usage.completion_tokens ?? usage.output_tokens)
	let total = num(usage.total_tokens)
	if (total === 0) total = prompt + completion
	if (total === 0) return null
	const effective = Math.max(0, prompt - cached) + completion

	const cfg = loadBudgetConfig(opts)
	const st = readBudgetState(now, opts)
	st.totals.promptTokens += prompt
	st.totals.cachedTokens += cached
	st.totals.completionTokens += completion
	st.totals.totalTokens += total
	st.totals.effectiveTokens += effective
	st.calls += 1
	const used = cfg.countCachedTokens ? st.totals.totalTokens : st.totals.effectiveTokens
	const over = used >= cfg.dailyTokens
	if (over && st.degradedAt === null) st.degradedAt = now
	writeBudgetState(st, opts)
	return budgetStatus(now, opts)
}

/** 把"轮内多跳"的 usage 累加成一个 usage 对象。 */
export function addUsage(acc, usage) {
	const out = acc && typeof acc === 'object' ? { ...acc } : { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }
	if (usage === null || usage === undefined || typeof usage !== 'object') return out
	const p = num(usage.prompt_tokens ?? usage.input_tokens)
	const c = num(usage.completion_tokens ?? usage.output_tokens)
	let t = num(usage.total_tokens)
	if (t === 0) t = p + c
	out.prompt_tokens = num(out.prompt_tokens) + p
	out.completion_tokens = num(out.completion_tokens) + c
	out.total_tokens = num(out.total_tokens) + t
	return out
}

function minIntervalFor(cfg, channel) {
	const per = cfg?.cooldown?.perChannel?.[channel]
	if (per !== undefined && Number.isFinite(Number(per))) return Math.max(0, Number(per))
	return Math.max(0, Number(cfg?.cooldown?.defaultMinIntervalMs) || 0)
}

/**
 * 主动外发的统一闸：先看预算降级，再看"同通道最小间隔"。
 * 放行则**当场把这次外发记进账本**（防两个调用同时过闸）；不放行不改任何状态。
 * 被动回复不经过这里。
 * @returns {{allowed:boolean, reason?:string, retryAfterMs?:number, channel:string}}
 */
export function allowOutbound(channel = 'default', now = Date.now(), opts = {}) {
	const ch = String(channel || 'default')
	// 硬急停优先于一切：STOP 在 → 主动外发一律拒（本地文件读，不调模型）
	if (isStopped(opts.stopFile)) return { allowed: false, reason: 'stopped', retryAfterMs: null, channel: ch }
	const cfg = loadBudgetConfig(opts)
	const status = budgetStatus(now, opts)
	if (status.degraded) return { allowed: false, reason: 'budget_degraded', retryAfterMs: null, channel: ch }
	const st = readBudgetState(now, opts)
	const interval = minIntervalFor(cfg, ch)
	const last = Number(st.lastOutbound?.[ch] ?? 0) || 0
	if (interval > 0 && last > 0 && now - last < interval) {
		return { allowed: false, reason: 'cooldown', retryAfterMs: interval - (now - last), channel: ch }
	}
	st.lastOutbound = { ...(st.lastOutbound ?? {}), [ch]: now }
	writeBudgetState(st, opts)
	return { allowed: true, channel: ch }
}
