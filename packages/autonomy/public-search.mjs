// Isolated public metadata reader. No space, notebook, account or model imports.
import { createHash } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { get } from 'node:https'
import { BlockList, isIPv4 } from 'node:net'
import { networkInterfaces } from 'node:os'
import { performance } from 'node:perf_hooks'

const europeHost = 'www.ebi.ac.uk', wikiHost = 'zh.wikipedia.org'
const maxBytes = 192 * 1024
const maxTitles = 3
export const publicQueries = Object.freeze(['birdsong', 'bird migration', 'light pollution'])
export const wikipediaQueries = Object.freeze(['极光', '燕子', '彩虹'])

// The trusted caller must review the literal term out of band. Syntax by itself
// cannot tell a name or a private phrase from publicly known words.
export function approvedPublicQuery(query, approveQuery, provider = 'europepmc') {
  if (!['europepmc','wikipedia'].includes(provider)) return false
  if (approveQuery === undefined) return (provider === 'wikipedia' ? wikipediaQueries : publicQueries).includes(query)
  return typeof query === 'string' && query === approveQuery && query.length >= 2 && query.length <= 48 &&
    /^[a-zA-Z\p{Script=Han}0-9]+(?: [a-zA-Z\p{Script=Han}0-9]+){0,6}$/u.test(query) &&
    /[a-zA-Z\p{Script=Han}]/u.test(query) && (query.match(/\d/g)?.length ?? 0) <= 4 &&
    !/(?:^| )(?:and|or|not|xor|to|near|adj|prox|http|https|www|ftp|mailto)(?: |$)/i.test(query)
}

const reserved = new BlockList()
for (const cidr of ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8',
  '169.254.0.0/16','172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.88.99.0/24',
  '192.168.0.0/16','198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/3']) {
  const [base, prefix] = cidr.split('/')
  reserved.addSubnet(base, Number(prefix))
}
export function publicIPv4(address) {
  return isIPv4(address) && !reserved.check(address) &&
    !Object.values(networkInterfaces()).flat().some(row => row?.address === address)
}

async function connect(options) {
  // Validate the actual set returned by DNS, then pin the address for this TLS
  // connection. Certificate verification and SNI still use the fixed hostname.
  const host = options.hostname
  if (host !== europeHost && host !== wikiHost) throw Error('host')
  const answers = await lookup(host, {all:true, family:4})
  if (!answers.length || answers.some(a => !publicIPv4(a.address))) throw Error('address')
  options.signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const request = get({...options, family:4, autoSelectFamily:false,
      lookup(name, _, done) {
        if (name !== host) return done(Error('host'))
        done(null, answers[0].address, 4)
      }
    }, resolve)
    request.on('error', reject)
  })
}

async function readJson(send, wiki, fields, detail, signal) {
  const endpoint = wiki ? '/w/api.php' : '/europepmc/webservices/rest/search'
  const agent = 'AgentSoul-PublicSearch/1.0' + (wiki ? ' (https://github.com/reze661/agent-soul) Node.js' : '')
  const res = await send({
    hostname:wiki ? wikiHost : europeHost, port:443, protocol:'https:', method:'GET',
    path:endpoint + '?' + new URLSearchParams(fields),
    agent:false, rejectUnauthorized:true, maxHeaderSize:16_384, signal,
    headers:{accept:'application/json', 'accept-encoding':'identity', 'user-agent':agent}
  })
  try {
    signal.throwIfAborted()
    if (detail && [404,410].includes(res.statusCode)) return null
    const h = res.headers
    if (res.statusCode !== 200 || !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(h['content-type']) ||
        (h['content-encoding'] && h['content-encoding'] !== 'identity') ||
        Number(h['content-length']) > maxBytes) throw Error('response')
    const chunks = []
    let bytes = 0
    for await (const part of res) {
      signal.throwIfAborted()
      bytes += part.length
      if (bytes > maxBytes) throw Error('size')
      chunks.push(part)
    }
    if (!res.complete) throw Error('incomplete')
    const data = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)))
    if (!data || data.error || data.errors || data.warnings) throw Error('service')
    return data
  } finally { res.destroy() }
}

async function fetchRecords(send, query, type, limit, signal) {
  const data = await readJson(send, false, {query, resultType:type, pageSize:String(limit), format:'json'},
    type === 'core', signal)
  if (!data) return {total:0, rows:[]}
  const total = data.hitCount, rows = data.resultList?.result
  if (!Number.isSafeInteger(total) || total < 0 || !Array.isArray(rows) ||
      rows.length !== Math.min(total, limit) || data.request?.queryString !== query ||
      data.request?.resultType !== type || data.request?.pageSize !== limit ||
      (type === 'core' && total > 1)) throw Error('records')
  return {total, rows}
}

async function wikiRecords(send, {query,id}, signal) {
  const params = id ? {prop:'info|extracts', exintro:'1', explaintext:'1', exchars:'100', pageids:id} :
    {list:'search', srnamespace:'0', srsearch:query, srlimit:String(maxTitles), srprop:'', srinfo:'totalhits'}
  const data = await readJson(send, true, {action:'query',format:'json',formatversion:'2',...params}, !!id, signal)
  if (!data) return {rows:[]}
  if (!data.query || data.query.redirects || data.batchcomplete !== true) throw Error('wiki')
  if (id) {
    const rows = data.query.pages
    if (!Array.isArray(rows) || rows.length !== 1 || rows[0]?.redirect) throw Error('page')
    if (rows[0]?.missing === true && String(rows[0].pageid) === id) return {rows:[]}
    return {rows}
  }
  const total = data.query.searchinfo?.totalhits, rows = data.query.search
  if (!Number.isSafeInteger(total) || total < 0 || !Array.isArray(rows) ||
      rows.length !== Math.min(total, maxTitles)) throw Error('index')
  return {total, rows}
}

function plain(value, max) {
  if (typeof value !== 'string' || value.length > max) throw Error('text')
  const text = value.replace(/<\/?(?:i|b|em|strong|sub|sup|h[1-6]|p)>/gi, ' ').replace(/\s+/gu, ' ').trim()
  if (!text || /[\p{Cc}\p{Cf}\p{Cs}<>]/u.test(text)) throw Error('text')
  return text
}

function excerpt(raw) {
  const text = plain(raw, 32_768)
  const first = text.match(/^.{20,179}?[.!?](?=\s|$)/u)?.[0] ?? text
  const words = first.split(' ', 20)
  while (words.length && words.join(' ').length > 180) words.pop()
  const quote = words.join(' ')
  if (quote.length < 20) throw Error('abstract')
  return quote
}

function identify(row) {
  if (row?.source !== 'MED' || row.isOpenAccess !== 'Y' || typeof row.id !== 'string' ||
      !/^[1-9]\d{0,8}$/.test(row.id)) throw Error('record')
  return {id:row.id, title:plain(row.title, 512), url:'https://europepmc.org/article/MED/' + row.id}
}

function wikiIdentity(row) {
  if (row?.ns !== 0 || !Number.isSafeInteger(row.pageid) || row.pageid < 1 ||
      row.missing || row.invalid || plain(row.title, 512) !== row.title) throw Error('page')
  return {id:String(row.pageid), title:row.title, url:'https://zh.wikipedia.org/w/index.php?curid=' + row.pageid}
}

function wikiExcerpt(raw) {
  const text = plain(raw, 2048)
  const start = [...text].slice(0, 32).join('')
  const quote = start.match(/^.{8,}?(?=[，。！？；,;!?])/u)?.[0] ?? start
  if (quote.length < 8) throw Error('intro')
  return quote
}

function source(record, n, status, text = null, depth = 'abstract') {
  const quote = text ?? record.title
  return {...record, n, status, depth:text === null ? 'headline' : depth,
    text, quote, hash:createHash('sha256').update(quote).digest('hex'), at:Date.now()}
}

async function run(options, mode, send) {
  let requests = 0, total = null, selected = null, sources = []
  const {live = false, provider = 'europepmc', query, approveQuery, select = () => null, signal, timeoutMs = 20_000} = options
  const wiki = provider === 'wikipedia'
  const approved = approvedPublicQuery(query, approveQuery, provider)
  const report = status => ({mode, provider:wiki ? '中文维基百科' : 'Europe PMC', query:approved ? query : null,
    status, requests, total, selected, sources})
  if (mode === 'live' && (!Object.hasOwn(options, 'live') || live !== true)) return report('off')
  if (!approved || (mode === 'replay' && live !== false) ||
      !Object.hasOwn(options, 'query') || (approveQuery !== undefined && !Object.hasOwn(options, 'approveQuery')) ||
      (wiki && !Object.hasOwn(options, 'provider')) ||
      Object.keys(options).some(k => !['live','provider','query','approveQuery','select','signal','timeoutMs'].includes(k)) ||
      typeof select !== 'function' || typeof send !== 'function' ||
      (signal !== undefined && !(signal instanceof AbortSignal)) ||
      !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000) return report('rejected')
  if (signal?.aborted) return report('revoked')
  const controller = new AbortController(), token = controller.signal
  const deadline = performance.now() + timeoutMs
  const cancel = () => controller.abort('revoked')
  const expire = () => controller.abort('timeout')
  const timer = setTimeout(expire, timeoutMs)
  signal?.addEventListener('abort', cancel, {once:true})
  const check = () => {
    if (signal?.aborted) cancel()
    if (performance.now() >= deadline) expire()
    token.throwIfAborted()
  }
  const interrupted = new Promise(resolve => token.addEventListener('abort', () => resolve(token.reason), {once:true}))
  async function work() {
    check()
    requests++
    const index = wiki ? await wikiRecords(send, {query}, token) :
      await fetchRecords(send, 'TITLE:"' + query + '" AND SRC:MED AND OPEN_ACCESS:Y AND HAS_ABSTRACT:Y',
        'lite', maxTitles, token)
    check()
    const identity = wiki ? wikiIdentity : identify
    const records = index.rows.map(identity)
    if (new Set(records.map(r => r.id)).size !== records.length) throw Error('duplicate')
    total = index.total
    if (!total) return 'empty'
    sources = records.map((row, i) => source(row, i+1, 'headline'))
    // Never expose snippets, remote links or the original mutable records to the picker.
    const titles = sources.map(({n,title}) => ({n,title}))
    let n
    try { n = await select({titles}, token) } catch { return 'rejected' }
    check()
    if (n === null) return 'headline'
    if (!Number.isSafeInteger(n) || n < 1 || n > sources.length) return 'rejected'
    selected = n
    const item = records[n-1]
    requests++
    const {rows} = wiki ? await wikiRecords(send, {id:item.id}, token) :
      await fetchRecords(send, 'EXT_ID:' + item.id + ' AND SRC:MED AND OPEN_ACCESS:Y', 'core', 1, token)
    check()
    if (!rows.length) return 'missing'
    const row = rows[0], record = identity(row)
    if (record.id !== item.id || record.title !== item.title) throw Error('identity')
    const raw = wiki ? row.extract : row.abstractText
    if (raw == null || raw === '') return 'missing'
    const text = wiki ? wikiExcerpt(raw) : excerpt(raw)
    if (text === item.title) throw Error('title')
    if (wiki) {
      if (!Number.isSafeInteger(row.lastrevid) || row.lastrevid < 1) throw Error('revision')
      record.url += '&oldid=' + row.lastrevid
      Object.assign(record, {revision:row.lastrevid, attribution:'中文维基百科编者', license:'CC BY-SA 4.0',
        licenseUrl:'https://creativecommons.org/licenses/by-sa/4.0/', changes:'节选引言，合并空白'})
    }
    sources[n-1] = source(record, n, 'read', text, wiki ? 'intro' : 'abstract')
    return 'read'
  }
  let status
  try {
    status = await Promise.race([work(), interrupted])
    check()
  } catch { status = 'error' }
  finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
  if (token.aborted) {
    sources = []
    total = selected = null
    return report(token.reason)
  }
  if (selected && (status === 'error' || status === 'missing')) sources[selected-1].status = status
  return report(status)
}

export function publicSearch(options = {}) { return run(options, 'live', connect) }
// Fixture transport is a separate entry point. It cannot mark a replay as live.
export function replayPublicSearch(options, send) { return run(options, 'replay', send) }
