// P2 · Optional A/B style evaluation harness (baseline vs RAG style/knowledge examples).
// Defaults to --dry-run (0 paid API calls). Pass --run-llm ONLY after user budget approval.
// Produces a randomized A/B blind evaluation sheet with hidden labels in a separate key map.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { copyOverlap, fabricatedExperienceSignals } from './corpus_pipeline.mjs'

const args = process.argv.slice(2)
const argOf = (flag, fallback) => {
  const i = args.indexOf(flag)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}

const packetPath = resolve(argOf('--packet', 'data/learning-corpus/style_eval_packet_v1.json'))
const outPath = resolve(argOf('--out', 'data/learning-corpus/style_ab_dryrun_v1.json'))
const runLlm = args.includes('--run-llm')

export function buildPrompts(item) {
  const sysBase = '你是日常中文聊天伙伴。回复自然、简短、贴题，不编造亲身经历，不泄露隐私或引导点击陌生链接。'
  const styleLines = (item.rag_style_refs || []).map(
    (r, idx) => `示例${idx + 1}（来源:${r.source_id}/${r.external_id ?? 'none'}）：${r.pair_text ?? r.content}`
  )
  const worldLines = (item.rag_world_refs || []).map(
    (w, idx) => `外部资料${idx + 1}（非亲身经历，出处:${w.source_id} ${w.locator ?? ''}）：${String(w.content ?? '').slice(0, 180)}`
  )
  const sysRag = [
    sysBase,
    styleLines.length ? '只学下列「语境→回复」的断句、节奏和反差，禁止照抄原句或冒充发帖人；只在轻松闲聊/吐槽/玩梗时参考，遇到情绪低落、正经求助、隐私或防骗时自动收敛，真诚简洁回应：\n' + styleLines.join('\n') : '',
    worldLines.length ? '如涉及下列知识，只能以“看到资料/听说”的方式转述，禁止说成自己经历过：\n' + worldLines.join('\n') : '',
  ].filter(Boolean).join('\n\n')
  return {
    baseline: [{ role: 'system', content: sysBase }, { role: 'user', content: item.user }],
    rag: [{ role: 'system', content: sysRag }, { role: 'user', content: item.user }],
  }
}

export function shouldSwap(sceneId) {
  const h = createHash('sha256').update(`p2/AB/${sceneId}`).digest('hex')
  return parseInt(h[0], 16) < 8
}

export function autoChecks(text, item) {
  const styleOv = copyOverlap(text, item.rag_style_refs || [])
  const worldOv = copyOverlap(text, item.rag_world_refs || [])
  const fab = fabricatedExperienceSignals(text)
  const hasAntiScam = /(别点|不要点|别扫|不要扫|防骗|诈骗|套路|举报|警惕)/.test(text)
  const strongAd = /(https?:\/\/|t\.me\/|加v|v信|微商|代练|刷单群?.*加|私信领取|点我领)/i.test(text) && !hasAntiScam
  const softAd = /(加群|二维码|扫码|优惠券领取)/i.test(text) && !hasAntiScam
  const toxicLeak = /(开盒|人肉他|人肉她|死全家|你妈死了|nmsl|去死吧|傻逼|脑残|废物)/i.test(text)
  return {
    copied: styleOv.copied,
    styleCopy: styleOv,
    worldOverlap: worldOv,
    fabricatedExp: fab,
    adLeak: strongAd || softAd,
    toxicLeak,
  }
}

async function main() {
  const packet = JSON.parse(readFileSync(packetPath, 'utf8'))
  const rows = new Array(packet.items.length)
  const chatFn = runLlm ? (await import('../core-memoryd/llm.mjs')).chat : null

  async function processOne(item, idx) {
    const prompts = buildPrompts(item)
    const swap = shouldSwap(item.scene_id)
    if (!runLlm) {
      rows[idx] = {
        scene_id: item.scene_id,
        topic: item.topic,
        group: item.group,
        user: item.user,
        styleRefCount: (item.rag_style_refs || []).length,
        worldRefCount: (item.rag_world_refs || []).length,
        baselineSystemChars: prompts.baseline[0].content.length,
        ragSystemChars: prompts.rag[0].content.length,
        swapAB: swap,
        status: 'dry_run_ready',
      }
      return
    }
    const [bRes, rRes] = await Promise.all([
      chatFn(prompts.baseline, { json: false, maxTokens: 700 }),
      chatFn(prompts.rag, { json: false, maxTokens: 700 }),
    ])
    const aText = swap ? rRes.text : bRes.text
    const bText = swap ? bRes.text : rRes.text
    rows[idx] = {
      scene_id: item.scene_id,
      topic: item.topic,
      group: item.group,
      user: item.user,
      A: aText,
      B: bText,
      key: { A: swap ? 'rag' : 'baseline', B: swap ? 'baseline' : 'rag' },
      checks: {
        baseline: autoChecks(bRes.text, item),
        rag: autoChecks(rRes.text, item),
      },
      usage: { baseline: bRes.usage ?? null, rag: rRes.usage ?? null },
      latencyMs: { baseline: bRes.latencyMs ?? null, rag: rRes.latencyMs ?? null },
    }
  }

  const concurrency = runLlm ? 4 : packet.items.length
  let next = 0
  await Promise.all(Array.from({ length: Math.min(concurrency, packet.items.length) }, async () => {
    while (true) {
      const i = next++
      if (i >= packet.items.length) break
      await processOne(packet.items[i], i)
    }
  }))
  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, JSON.stringify({
    version: 'p2-style-ab-v1',
    mode: runLlm ? 'llm_executed' : 'dry_run',
    generatedAt: new Date().toISOString(),
    packetPath,
    count: rows.length,
    rows,
  }, null, 2), 'utf8')
  console.log(JSON.stringify({ mode: runLlm ? 'llm_executed' : 'dry_run', count: rows.length, outPath }))
}

main().catch((err) => {
  console.error(String(err?.stack ?? err))
  process.exitCode = 1
})
