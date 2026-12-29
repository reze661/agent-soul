// Real DSH HTTP listener, guard proxy and SQLite journal. Both remote ends are
// disposable loopback fixtures. Optionally pass a trusted unpacked package root.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../', import.meta.url))
const { createRuntime } = await import(pathToFileURL(join(root, 'packages/dsh-plugin/runtime.mjs')))
const loop = '127.0.0.1', self = 420000 + process.pid
const prompts = [], sends = [], answers = new Map()
let runtime, port, hold, problem, sequence = 0

async function listen(server) {
  server.listen(0, loop)
  await once(server, 'listening')
  return server.address().port
}
async function close(server) {
  if (!server.listening) return
  const ended = once(server, 'close')
  server.close()
  server.closeAllConnections()
  await ended
}

const fake = createServer(async (req, res) => {
  try {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks))
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/v1/chat/completions') {
      assert.equal(req.headers.authorization, 'Bearer FIXTURE-MODEL')
      const question = body.messages.at(-1).content
      prompts.push(body.messages)
      if (hold && question === hold.question) {
        hold.entered.resolve()
        await hold.release.promise
      }
      if (res.destroyed) return // cancellation may also abort the upstream request
      const message = { role:'assistant', content:answers.get(question) ?? '可以呀。' }
      return res.end(JSON.stringify({ choices:[{ finish_reason:'stop', message }] }))
    }
    assert.equal(req.headers.authorization, undefined)
    assert(['/send_private_msg', '/send_group_msg'].includes(req.url))
    assert.equal(body.auto_escape, true)
    const target = req.url === '/send_private_msg' ? body.user_id : body.group_id
    sends.push([req.url, target, body.message])
    res.end(JSON.stringify({ status:'ok', retcode:0, data:{ message_id:9000 + sends.length } }))
  } catch (e) { problem = e; res.destroy() }
})

function dm(message, user = 10) {
  return { post_type:'message', message_type:'private', sub_type:'friend', user_id:user,
    self_id:self, sender:{user_id:user}, time:Math.floor(Date.now()/1000)+1, message_id:++sequence, message }
}
function group(room, text, user = 11) {
  const parts = [{ type:'at', data:{ qq:String(self) } }, { type:'text', data:{ text } }]
  return { ...dm(parts, user), message_type:'group', sub_type:'normal', group_id:room }
}
async function post(event) {
  const res = await fetch('http://' + loop + ':' + port + '/onebot/event', {
    method:'POST', redirect:'error', signal:AbortSignal.timeout(10000),
    headers:{ 'x-adapter-token':'FIXTURE-ADAPTER-ONLY-154', connection:'close' }, body:JSON.stringify(event),
  })
  const result = await res.json()
  if (problem) throw problem
  assert.equal(res.status, 200)
  assert.equal(result.ok, true)
  return result.delivered
}
const privateSend = text => ['/send_private_msg', 10, text]
const groupSend = (room, text) => ['/send_group_msg', room, text]
const questions = from => prompts.slice(from).map(messages => messages.at(-1).content)

// A duplicate of the second event gives us a barrier without polling or sleeps.
// At least one copy must finish before the held answer is released. Either copy
// can win admission, and cancellation may finish the old request immediately.
async function overlap(first, second, expected, {user = 10, cancelQueued = false} = {}) {
  const p = prompts.length, s = sends.length
  const entered = Promise.withResolvers(), release = Promise.withResolvers()
  hold = { question:first, entered, release }
  const requests = [post(dm(first))]
  async function queue(event) {
    const copies = [post(event), post(event)]
    requests.push(...copies)
    await Promise.race(copies)
  }
  try {
    await Promise.race([entered.promise, requests[0].then(() => assert.fail('first model call missing'))])
    await queue(dm(second, user))
    if (cancelQueued) await queue(dm('先别发了'))
    release.resolve()
    const delivered = await Promise.all(requests)
    assert.deepEqual(sends.slice(s), expected.map(privateSend), second)
    assert.equal(delivered.filter(Boolean).length, expected.length, second)
    return p
  } finally {
    release.resolve()
    await Promise.allSettled(requests)
    hold = null
  }
}

async function correction(first, stale, second, fresh) {
  answers.set(first, stale)
  answers.set(second, fresh)
  const p = await overlap(first, second, [fresh])
  assert.deepEqual(questions(p), [first, second])
  assert(await post(dm('接着说说吧')))
  // Check the corrected prompt and the next round, including system notes.
  for (const prompt of prompts.slice(p + 1)) {
    const text = JSON.stringify(prompt)
    assert(!text.includes(first) && !text.includes(stale), 'superseded pair leaked into context')
  }
  assert.deepEqual(prompts.at(-1).slice(-3, -1), [
    { role:'user', content:second }, { role:'assistant', content:fresh },
  ])
}

async function privateTurns() {
  await correction('我周六去公园', '周六见。', '刚才说错了，我周日去公园', '周日见。')
  await correction('我想喝凉茶', '凉茶来啦。', '改口，我想喝温水', '温水也好。')
  const first = '西瓜怎么挑？', second = '葡萄怎么洗？'
  answers.set(first, '看看瓜蒂。')
  answers.set(second, '用清水冲洗。')
  const p = await overlap(first, second, [answers.get(first), answers.get(second)])
  assert.deepEqual(questions(p), [first, second])
  assert.equal(prompts.at(-1).at(-2).content, answers.get(first))

  const question = '树莓是什么颜色？'
  answers.set(question, '有红色的。')
  for (const meta of ['“先别发了”是什么意思？', '先别发了是什么意思？']) {
    answers.set(meta, '是请人暂时别发送。')
    const q = await overlap(question, meta, [answers.get(question), answers.get(meta)])
    assert.deepEqual(questions(q), [question, meta])
  }
  const foreign = await overlap(question, '先别发了', [answers.get(question)], {user:12})
  assert.deepEqual(questions(foreign), [question])

  const withdrawn = '聊聊山茶花吧'
  answers.set(withdrawn, '山茶花有很多品种。')
  const cancelled = await overlap(withdrawn, '先别发了', [])
  assert.deepEqual(questions(cancelled), [withdrawn])
  assert(await post(dm('换一首小诗吧')))
  assert(!JSON.stringify(prompts.at(-1)).includes(withdrawn))

  // Both the in-flight answer and a second ordinary question are still unsent.
  // Cancel before releasing the first model call. The queued question must not
  // reach the model, even after the next independent private turn starts.
  const queued = '白桦树长什么样？', busy = '蒲公英怎么传播种子？'
  const pending = await overlap(busy, queued, [], {cancelQueued:true})
  assert.deepEqual(questions(pending), [busy])
  assert(await post(dm('来聊聊雨后的彩虹吧')))
  assert.deepEqual(questions(pending), [busy, '来聊聊雨后的彩虹吧'])
  assert(!JSON.stringify(prompts.at(-1)).includes(queued))
  assert(!JSON.stringify(prompts.at(-1)).includes(busy))
}

async function groupTurns(start) {
  const p = prompts.length, s = sends.length, began = Date.now()
  const burst = Array.from({length:9}, (_, i) => group(71, '第' + (i+1) + '个问题，今天有空吗？', 11+i))
  const delivered = await Promise.all(burst.map(post))
  assert.equal(delivered.filter(Boolean).length, 1)
  assert.equal(prompts.length - p, 1)
  assert.deepEqual(sends.slice(s), [groupSend(71, '可以呀。')])
  await runtime.stop()
  await start() // Fresh runtime, same disposable data directory, new message ID.
  assert.equal(await post(group(71, '重启后再问一句？', 25)), false)
  assert(Date.now() - began < 15000, 'fixture too slow to check the short cooldown')
  assert.equal(prompts.length - p, 1)
  assert.deepEqual(sends.slice(s), [groupSend(71, '可以呀。')])

  // Replay the 153 probe as well. Same room, member and question each time,
  // nine unique message IDs, plus one duplicate of the first event.
  const beforeBurst = prompts.length, sentBurst = sends.length, beganBurst = Date.now()
  for (let i = 0; i < 9; i++) {
    const event = group(75, '今天有空吗')
    assert.equal(await post(event), i === 0)
    if (i === 0) assert.equal(await post(event), false)
  }
  assert(Date.now() - beganBurst < 15000, 'fixture too slow for the same-member burst')
  assert.deepEqual(questions(beforeBurst), ['今天有空吗'])
  assert.deepEqual(sends.slice(sentBurst), [groupSend(75, '可以呀。')])

  const long = '青'.repeat(100)
  for (const [room, question, answer, allowed] of [
    [72, '今天聊什么？', long, false],
    [73, '进度怎么样了？', '我已经发送好了。', false],
    [74, '请详细解释一下春天为什么会开花', long, true],
  ]) {
    const before = prompts.length, sent = sends.length
    answers.set(question, answer)
    assert.equal(await post(group(room, question)), allowed, question)
    assert.deepEqual(questions(before), [question])
    assert.deepEqual(sends.slice(sent), allowed ? [groupSend(room, answer)] : [])
  }
  // The same ordinary long answer is still valid in private.
  const sent = sends.length
  assert(await post(dm('今天聊什么？')))
  assert.deepEqual(sends.slice(sent), [privateSend(long)])
}

const home = mkdtempSync(join(tmpdir(), 'soul-turns-'))
process.env.HOME=process.env.USERPROFILE=home
const probe = createServer()
try {
  const endpoint = 'http://' + loop + ':' + await listen(fake)
  port = await listen(probe)
  await close(probe)
  const dataDir = join(home, 'data'), configPath = join(home, 'runtime.json')
  mkdirSync(dataDir)
  const env = { MODEL:'FIXTURE-MODEL', SEND:endpoint, ADAPTER:'FIXTURE-ADAPTER-ONLY-154' }
  writeFileSync(configPath, JSON.stringify({ version:1, dshRuntime:{enabled:true}, dataDir,
    ports:{onebot:port}, llm:{model:'fixture', apiKeyEnv:'MODEL', baseURL:endpoint+'/v1'},
    channels:{onebot:{enabled:true, selfId:String(self), ownerId:'10', allowedPrivateUsers:['10'],
      allowedGroups:['71','72','73','74','75','76','77'], participantsInformed:true, allowModelProcessing:true,
      allowOwnerContext:true, legacyWriterStopped:true, deliveryEnabled:true, sessionId:'fixture',
      revision:'fixture', tokenEnv:'ADAPTER', sendUrlEnv:'SEND'}} }))
  async function start() {
    runtime = createRuntime({configPath, env})
    const status = await runtime.start()
    assert.equal(status.phase, 'running', status.issue)
    assert.equal(status.delivery, true)
  }
  await start()
  await privateTurns()
  await groupTurns(start)
  // A reservation failure must also invalidate another room's unsent draft.
  const entered=Promise.withResolvers(), release=Promise.withResolvers()
  hold={question:'没发出的群聊草稿',entered,release}
  const pending=post(group(76,hold.question))
  await Promise.race([entered.promise,pending.then(()=>assert.fail('no pending group request'))])
  const locker=new DatabaseSync(join(dataDir,'onebot-groups.sqlite'))
  try {
    locker.exec('BEGIN IMMEDIATE')
    assert(!await post(group(77,'另一个群的问题')))
    assert(!runtime.status().modules.group)
    assert.equal(runtime.status().transport.pacing,'failed')
  } finally {locker.close();release.resolve()}
  assert(!await pending)
  hold=null
  assert(!await post(group(77,'锁释放后也不擅自重开')))
  assert(await post(dm('私聊仍然可用')))
  console.log('PASS pacing failure cancels other pending group drafts and disables group status, private reply still works')
  if (problem) throw problem
  console.log(JSON.stringify({ ok:true, corrections:2, ordered:true, quoted:true, foreign:true,
    unquoted:true, silentCancel:true, queuedCancel:true, burst:9, burstReplies:1,
    sameMemberBurst:9, sameMemberReplies:1, restartCapped:true, groupOutput:true, privateControl:true }))
} finally {
  hold?.release.resolve()
  await runtime?.stop()
  await close(probe)
  await close(fake)
  rmSync(home, {recursive:true, force:true})
}
