/**
 * 状态 → 一行提示词（M4-A1）。
 *
 * 为什么只给一行：状态要是写成"我今天很难过"那种，她会开始**汇报情绪**，比没有更假。
 * 所以只给"此刻的倾向"，加一句"顺着它说话，别报告状态"。
 *
 * 预算 60 字（含标签），超出就砍后面的分句——宁可少一个情绪词，也不要顶掉她的语气规则。
 */

const BUDGET = 60

function nightOf(h) {
	return h >= 23.5 || h < 7.5
}

export function hintOf(s, now = Date.now(), opts = {}) {
	if (!s) return null
	const d = new Date(now)
	const h = d.getHours() + d.getMinutes() / 60
	const disableFakeSleep = Boolean(opts.disableFakeSleep)
	const isNight = nightOf(h)
	const parts = []
	if (isNight && !disableFakeSleep) {
		parts.push('困了，脑子有点慢')
	} else {
		if (Number(s.energy) < 0.35) parts.push('有点累，不太想动')
		if (Number(s.social) > 0.7) parts.push('有点想找人说说话')
		if (Number(s.tension) > 0.4) parts.push('心里有根弦没解开')
		if (Number(s.valence) < -0.2) parts.push('心情有点低')
		else if (Number(s.valence) > 0.4) parts.push('心情不错')
		if (Number(s.arousal) > 0.7) parts.push('有点兴奋')
	}
	if (parts.length === 0) parts.push('没什么起伏')

	// 先拼满，再看要不要砍到预算内
	const tail = '。（顺着它说话，别报告状态）'
	const pick = (n) => `[现在的我] ${parts.slice(0, n).join('，')}${tail}`
	let text = pick(2)
	if (text.length > BUDGET) text = pick(1)
	if (text.length > BUDGET) text = `[现在的我] ${parts[0]}。` // 极端情况只留一句
	return {
		text,
		chars: text.length,
		budget: BUDGET,
		night: isNight,
		fakeSleepDisabled: disableFakeSleep,
		parts: parts.slice(0, text === pick(2) ? 2 : 1),
		sig: `h1|${isNight && !disableFakeSleep ? 'n' : 'd'}|e${Math.round(Number(s.energy ?? 0) * 10)}|s${Math.round(Number(s.social ?? 0) * 10)}|t${Math.round(Number(s.tension ?? 0) * 10)}|v${Math.round(Number(s.valence ?? 0) * 10)}|a${Math.round(Number(s.arousal ?? 0) * 10)}`,
		at: now,
	}
}

export const HINT_BUDGET = BUDGET