import { preference, repeatedLabel } from './choice.mjs'

const week = 7 * 86_400_000
const restHalfLife = 3 * 3_600_000
const epsilon = 1e-9

// Results are in settlement order. A newer neutral result replaces an older
// success or miss, even when the two settlements have the same timestamp.
function adjustment(results, topic, now) {
  const last = results.findLast(r => r.topic === topic && r.verified <= now)
  if (!last || now - last.verified >= week) return 0
  const bonus = Math.max(-1, Math.min(1, last.after - 1)) * (1 - (now - last.verified) / week)
  // The caller attaches the first actual rest to its specific settlement.
  if (last.after !== 0 || !Object.hasOwn(last, 'restedAt')) return bonus
  const { restedAt } = last
  if (!Number.isSafeInteger(restedAt) || restedAt < last.verified || restedAt > now) return bonus
  return bonus * 2 ** (-(now - restedAt) / restHalfLife)
}

function earliestPair(rows, used) {
  const samples = rows.filter(r => r.kind === 'sample' && r.depth === 'labels' && !used.has(r.ref))
    .sort((a, b) => a.observed - b.observed || (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0))
  let first
  for (const row of samples) {
    if (!first) {
      if (repeatedLabel(row) !== null) first = row
    } else if (row.observed > first.observed && row.ref !== first.ref) {
      // A second sample with zero matches is just as admissible as a success.
      return [first, row]
    }
  }
  return null
}

// The caller provides active observations, verified results with live sources,
// and the current holds and budget. Choosing does not consume any of them.
export function chooseIdle({ rows, results, holds, used, remaining, now }) {
  const candidates = []
  const ready = []
  for (const topic of ['cat', 'art']) {
    const local = rows.filter(row => row.topic === topic)
    const base = preference(local, now)?.score ?? null
    const bonus = adjustment(results, topic, now)
    const score = base === null ? null : base + bonus
    let availability = base === null ? 'no-interest' : holds[topic]
    if (availability === 'open') {
      const pair = earliestPair(local, used)
      availability = pair ? 'ready' : 'no-material'
      if (pair) ready.push({ topic, score, pair })
    }
    candidates.push({ topic, base, bonus, score, availability })
  }

  const skip = status => ({ status, topic: null, candidates, pair: null })
  if (!(remaining >= 1)) return skip('budget')
  if (candidates.every(c => c.base === null)) return skip('no-interest')
  if (!ready.length) return skip(candidates.some(c => c.availability === 'no-material')
    ? 'no-material' : 'blocked')

  const [best, other] = ready.sort((a, b) => b.score - a.score)
  if (best.score <= 2.5 + epsilon) return skip('rest')
  if (other && best.score - other.score <= epsilon) return skip('undecided')
  return { status: 'ready', topic: best.topic, candidates, pair: best.pair }
}
