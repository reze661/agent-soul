// DSH boundary test. Real HTTP and SQLite, disposable identities, no host settings.
// Optional argument points at the unpacked package directory.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../', import.meta.url))
const load = file => import(pathToFileURL(join(root, 'packages', file)))
const { createRuntime } = await load('dsh-plugin/runtime.mjs')
const { readRuntime } = await load('dsh-plugin/config.mjs')
const { cardDigest } = await load('channels/onebot-qq/social-policy.mjs')

const loop = '127.0.0.1'
async function listen(server) {
  server.listen(0, loop)
  await once(server, 'listening')
  return server.address().port
}
async function close(server) {
  if (!server.listening) return
  const closed = once(server, 'close')
  server.close()
  server.closeAllConnections()
  await closed
}

const prompts = [], sends = [], reflections = []
let problem, runtime, acknowledge = true
const fake = createServer(async (req, res) => {
  try {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks))
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/v1/chat/completions') {
      assert.equal(req.headers.authorization, 'Bearer FIXTURE-MODEL')
      prompts.push(body.messages)
      const message = { role:'assistant', content:'听起来挺有意思。' }
      if (body.response_format) {
        // Propose every supplied quote so accidentally exposed sources are observable.
        const input = JSON.parse(body.messages.at(-1).content)
        reflections.push(input)
        const items = input.messages.map(({ source, text }) => ({ source, kind:'fact', quote:text }))
        message.content = JSON.stringify({ items })
      }
      return res.end(JSON.stringify({ choices:[{ finish_reason:'stop', message }] }))
    }
    assert(['/send_group_msg','/send_private_msg'].includes(req.url))
    assert.equal(req.headers.authorization, undefined)
    const id = 9000 + sends.length
    sends.push({ action:req.url, body, id })
    // Transport success without an actual receipt is deliberately ambiguous.
    res.end(JSON.stringify({ status:'ok', retcode:0, data:acknowledge ? { message_id:id } : {} }))
  } catch (e) { problem = e; res.destroy() }
})

const home = mkdtempSync(join(tmpdir(), 'soul-social-'))
const realNow = Date.now
let offset = 0
try {
  // Move only this test process forward, without a minute-long sleep.
  Date.now = () => realNow() + offset
  const endpoint = 'http://' + loop + ':' + await listen(fake)
  const probe = createServer(), port = await listen(probe)
  await close(probe)
  const configPath = join(home, 'runtime.json'), dataDir = join(home, 'data')
  const socialPolicyPath = join(home, 'policy.json')
  mkdirSync(dataDir)
  const env = { ADAPTER:'FIXTURE-ADAPTER-ONLY-152', MODEL:'FIXTURE-MODEL', SEND:endpoint }
  const c = {
    enabled:true, selfId:'42', ownerId:'10', sessionId:'fixture', revision:'v1',
    allowOwnerContext:true, allowedPrivateUsers:['10'], allowedGroups:['71','72'],
    participantsInformed:true, allowModelProcessing:true, deliveryEnabled:true, legacyWriterStopped:true,
    initiative:{ mode:'off' }, tokenEnv:'ADAPTER', sendUrlEnv:'SEND', socialPolicyPath,
  }
  const cfg = {
    version:1, dshRuntime:{ enabled:true }, dataDir, ports:{ onebot:port },
    persona:{ publicPrompt:'自然地回应。', rolePrompt:'私聊专属的紫藤花架。' },
    llm:{ baseURL:endpoint + '/v1', apiKeyEnv:'MODEL', model:'fixture' }, channels:{ onebot:c },
  }
  const now = Date.now(), grants = { context:true, impression:true, share:true, proactive:false }
  const policy = {
    schema:1, enabled:true, revision:'policy-01', policyRevision:c.revision,
    selfId:c.selfId, ownerId:c.ownerId, sessionId:c.sessionId,
    groups:c.allowedGroups.map(id => ({
      id, version:'group-' + id, ...grants, ownerIsMember:true, cards:[],
      members:['11','12'].map(uid => ({
        id:uid, version:'member-' + id + '-' + uid, ...grants, approved:[],
        from:now-60000, until:now+3600000,
      })),
    })),
  }
  const save = () => writeFileSync(socialPolicyPath, JSON.stringify(policy))
  writeFileSync(configPath, JSON.stringify(cfg))
  save()
  async function restart() {
    await runtime?.stop()
    runtime = createRuntime({ configPath, env })
    const state = await runtime.start()
    assert.equal(state.phase, 'running', state.issue)
    assert(state.delivery && state.modules.group)
    assert.equal(state.modules.initiative, 'off')
  }
  const time = () => Math.floor(Date.now()/1000) + 1
  let seq = 0
  const group = (text, user=11, room=71) => ({
    post_type:'message', message_type:'group', sub_type:'normal', self_id:42, group_id:room,
    user_id:user, sender:{ user_id:user, nickname:'同名纸鹤', card:'同名纸鹤' }, message_id:++seq, time:time(),
    message:[{ type:'at', data:{ qq:42 } }, { type:'text', data:{ text } }],
  })
  const privateEvent = (text, user=10) => ({
    post_type:'message', message_type:'private', sub_type:'friend', self_id:42,
    user_id:user, sender:{ user_id:user }, message_id:++seq, time:time(), message:text,
  })
  async function post(event) {
    const response = await fetch('http://' + loop + ':' + port + '/onebot/event', {
      method:'POST', body:JSON.stringify(event), headers:{ 'x-adapter-token':env.ADAPTER, connection:'close' },
      signal:AbortSignal.timeout(8000),
    })
    assert.equal(response.status, 200)
    const result = await response.json()
    if (problem) throw problem
    assert.equal(result.ok, true)
    return result
  }
  const ownerOnly = /紫藤花架|翠绿风铃/
  const groupOnly = /玻璃海豚|同名纸鹤|纸箱|红围巾|木马|热气球|蘑菇|猫|群里有什么趣事/
  async function chat(event) {
    const p = prompts.length, s = sends.length
    const result = await post(event)
    assert.equal(result.delivered, acknowledge, JSON.stringify(result))
    assert.equal(prompts.length, p+1)
    assert.equal(sends.length, s+1)
    const prompt = JSON.stringify(prompts[p]), { action, body, id } = sends[s]
    assert.equal(body.auto_escape, true)
    if (event.message_type === 'group') {
      assert.equal(action, '/send_group_msg')
      assert.equal(body.group_id, event.group_id)
      assert.doesNotMatch(prompt, ownerOnly)
    } else {
      assert.equal(action, '/send_private_msg')
      assert.equal(body.user_id, 10)
      assert.match(prompt, /紫藤花架/)
      assert.doesNotMatch(prompt, groupOnly)
    }
    return { prompt, output:id, event }
  }
  async function quiet(event) {
    const p = prompts.length, s = sends.length
    assert.equal((await post(event)).delivered, false)
    assert.equal(prompts.length, p)
    assert.equal(sends.length, s)
  }
  async function recall(turn, output=false) {
    const user = output ? 42 : turn.event.user_id
    await quiet({ post_type:'notice', notice_type:'group_recall', self_id:42, time:time(),
      user_id:user, operator_id:user, group_id:turn.event.group_id,
      message_id:output ? turn.output : turn.event.message_id })
  }

  await restart()
  const follow = '那后来呢', memory = '你还记得我喜欢什么吗', story = '群里有什么趣事吗'
  await chat(privateEvent('我把翠绿风铃收起来啦。'))
  const ambient = group('窗台有个玻璃海豚。')
  ambient.message.shift()
  await quiet(ambient)
  const ask = async (...args) => (await chat(group(...args))).prompt
  assert.doesNotMatch(await ask(follow), /玻璃海豚/)
  await ask('我在窗台上摆了一个玻璃海豚。')
  assert.doesNotMatch(await ask(follow, 12), /玻璃海豚/)
  assert.doesNotMatch(await ask(follow, 11, 72), /玻璃海豚/)
  assert.match(await ask(follow), /玻璃海豚/)
  assert.doesNotMatch(await ask('今天午饭吃什么呢'), /玻璃海豚/)
  await ask('玻璃海豚在阳光下闪闪发亮。')
  offset += 62000
  assert.doesNotMatch(await ask(follow), /玻璃海豚/)
  acknowledge = false
  await chat(group('我的玻璃海豚又找到啦。'))
  acknowledge = true
  assert.doesNotMatch(await ask(follow), /玻璃海豚/)
  await chat(privateEvent('接着聊吧。'))
  console.log('PASS direct mention, same-name and cross-group isolation, follow-up relevance, 60 s expiry and missing receipt')

  await ask('我喜欢猫')
  await restart()
  assert.doesNotMatch(await ask(memory, 12), /猫/)
  assert.doesNotMatch(await ask(memory, 11, 72), /猫/)
  assert.doesNotMatch(await ask('今天天气如何'), /猫/)
  assert.match(await ask(memory), /猫/)
  await post(group('我不喜欢猫了'))
  await restart()
  assert.doesNotMatch(await ask(memory), /猫/)
  await ask('我喜欢猫')
  assert.match(await ask(memory), /猫/)
  await post(group('忘掉我的群聊印象'))
  await restart()
  assert.doesNotMatch(await ask(memory), /猫/)
  console.log('PASS scoped preference survives restart, denial and explicit forgetting remove it durably')

  // A fresh declaration, not an ordinary message, can re-enable a stopped member.
  await ask('我喜欢猫')
  assert.doesNotMatch(await ask(memory), /猫/)
  const room = policy.groups[0]
  room.members[0].version='member-71-renewed'
  room.members[0].from=Date.now()
  save()
  assert.deepEqual(runtime.status().social,{state:'ready',context:true,impression:true,share:true,proactive:false})
  function draft(text, ...turns) {
    const card = {
      id:'story-00' + room.cards.length, text, until:now+1800000, active:true,
      sources:turns.map(({ event }) => ({ userId:String(event.user_id), messageId:String(event.message_id) })),
    }
    room.cards.push(card)
    return card
  }
  function approve(card, member) {
    member.approved.push(cardDigest(policy, room, card))
    save()
  }
  async function request(expected) {
    const p = prompts.length, s = sends.length
    const result = await post(privateEvent(story))
    assert.equal(prompts.length, p, 'a group story request must never reach the model')
    if (!expected) {
      // A neutral local reply or silence is fine, a story or source is not.
      assert(sends.length <= s+1)
      if (sends.length === s) return assert.equal(result.delivered, false)
      assert.doesNotMatch(JSON.stringify(sends[s].body.message), groupOnly)
    } else {
      assert.equal(sends.length, s+1)
      assert.equal(sends[s].body.message, expected.text)
    }
    assert.equal(result.delivered, true)
    assert.equal(sends[s].action, '/send_private_msg')
    assert.equal(sends[s].body.user_id, 10)
    assert.equal(sends[s].body.auto_escape, true)
  }
  await request()
  const a = await chat(group('有个纸箱歪歪扭扭地走过客厅。'))
  const b = await chat(group('红围巾从箱底拖了一路。', 12))
  const shared = draft('群友看见一个系着红围巾的纸箱在散步。', a, b)
  approve(shared, room.members[0])
  await request()
  approve(shared, room.members[1])
  await quiet(privateEvent(story, 11))
  await request(shared)
  await chat(privateEvent('晚饭想吃点清淡的。'))
  await restart()
  await request()
  console.log('PASS owner-only local sharing, all source approvals, exact reviewed text, no private model/history leak or replay')

  // Each veto is exercised with a fresh approved card, before it can be spent.
  const vetoes = [
    ['小木马在转圈。', '群友看到一匹会转圈的木马。', turn => recall(turn)],
    ['热气球慢慢飞了起来。', '群友分享了热气球升空的趣事。', turn => recall(turn, true)],
    ['今天看见两朵蘑菇。', '群友遇见了两朵蘑菇。', () => quiet({
      post_type:'notice', notice_type:'group_decrease', sub_type:'leave', self_id:42,
      group_id:71, user_id:11, operator_id:11, time:time(),
    })],
  ]
  for (const [source, text, veto] of vetoes) {
    const turn = await chat(group(source))
    approve(draft(text, turn), room.members[0])
    await veto(turn)
    await request()
    await restart()
    await request()
  }
  await chat(privateEvent('明天去散步吧。'))
  assert.doesNotMatch(JSON.stringify(runtime.status()), groupOnly)
  await runtime.stop()
  const db = new DatabaseSync(join(dataDir, 'onebot-inbox.sqlite'), { readOnly:true, allowExtension:false })
  try {
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
    assert(db.prepare("SELECT 1 FROM inbox WHERE state='confirmed'").get())
    assert(db.prepare("SELECT 1 FROM inbox WHERE state='unknown'").get())
  } finally { db.close() }
  console.log('PASS source recall, group reply recall and membership loss block unspent cards across restart')

  // A clean profile with the real writer and automatic reflection. Only the
  // ordinary private control turn should become an owner source or a quote.
  const writer = structuredClone(cfg)
  writer.dataDir = join(home, 'writer')
  mkdirSync(writer.dataDir)
  Object.assign(writer.channels.onebot, { ownerWriter:'agent-soul', readOwnerStore:true, allowReflection:true })
  writeFileSync(configPath, JSON.stringify(writer))
  await restart()
  assert.equal(runtime.status().checks.memory, 'writer')
  assert.equal(runtime.status().modules.reflection, true)
  const source = await chat(group('我在纸箱里找到了玻璃海豚', 12))
  const reviewed = draft('群友发现纸箱里藏着一只玻璃海豚。', source)
  approve(reviewed, room.members[1])
  await request(reviewed)
  const fact = '我喜欢翠绿风铃'
  await chat(privateEvent(fact))
  const ownerPath = readRuntime(configPath, env).cfg.paths.memorydDb
  const owner = new DatabaseSync(ownerPath, { readOnly:true, allowExtension:false })
  try {
    const count = owner.prepare('SELECT count(*) n FROM owner_processed')
    for (let i=0; i<120 && !count.get().n && !problem; i++) await sleep(50)
    if (problem) throw problem
    assert.equal(count.get().n, 1, 'only the ordinary private turn should reach the writer')
    assert.deepEqual(reflections.map(input => input.messages.map(row => row.text)), [[fact]])
    assert.doesNotMatch(JSON.stringify(reflections), groupOnly)
    for (const table of ['raw_messages','memories']) {
      assert.deepEqual(owner.prepare('SELECT content FROM ' + table).all().map(row => row.content), [fact], table)
    }
  } finally { owner.close() }
  await runtime.stop()
  assert.doesNotMatch(readFileSync(ownerPath).toString('utf8'), groupOnly)
  console.log('PASS live owner reflection stores only the private control, excluding group input, story request and reviewed text')
} finally {
  try { await runtime?.stop() } finally {
    Date.now = realNow
    await close(fake)
    rmSync(home, { recursive:true, force:true })
  }
}
