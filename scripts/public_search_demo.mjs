import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { approvedPublicQuery, publicQueries, publicSearch, wikipediaQueries } from '../packages/autonomy/public-search.mjs'

export async function demonstrate(args) {
  const flags = new Map()
  for (let i = 0; i < args.length; i++) {
    const key = args[i]
    if (!['--live','--provider','--query','--approve-query','--read','--out'].includes(key) || flags.has(key)) throw Error('option')
    const value = key === '--live' ? true : args[++i]
    if (!value || (typeof value === 'string' && value.startsWith('--'))) throw Error('value')
    flags.set(key, value)
  }
  const provider = flags.get('--provider') ?? 'europepmc'
  const query = flags.get('--query') ?? (provider === 'wikipedia' ? '极光' : 'birdsong')
  const approveQuery = flags.get('--approve-query')
  if (!approvedPublicQuery(query, approveQuery, provider) || (approveQuery && !flags.has('--query')) ||
      (flags.has('--read') && !/^[1-3]$/.test(flags.get('--read'))))
    throw Error('choice')
  const out = flags.has('--out') ? resolve(flags.get('--out')) : null
  if (out) mkdirSync(out)
  const control = new AbortController()
  const revoke = () => control.abort()
  process.once('SIGINT', revoke)
  let result
  try {
    result = await publicSearch({live:flags.has('--live'), provider, query, approveQuery, signal:control.signal,
      select:() => flags.has('--read') ? Number(flags.get('--read')) : null})
  } finally { process.off('SIGINT', revoke) }
  if (out) writeFileSync(join(out,'public-search.json'), JSON.stringify(result,null,2) + '\n', {flag:'wx'})
  return result
}

if (import.meta.main ?? (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))) {
  try {
    const result = await demonstrate(process.argv.slice(2))
    console.log(JSON.stringify(result,null,2))
    if (['error','timeout','revoked','missing','rejected'].includes(result.status)) process.exitCode = 1
  } catch {
    console.error('用法：node scripts/public_search_demo.mjs [--live] [--provider europepmc|wikipedia] [--query 公开词] [--approve-query 同一个公开词] [--read 1|2|3] [--out 尚不存在的目录]')
    console.error('Europe PMC 预设公开词：' + publicQueries.join(' / '))
    console.error('中文维基百科预设公开词：' + wikipediaQueries.join(' / '))
    process.exitCode = 1
  }
}
