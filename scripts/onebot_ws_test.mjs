// Optional integration test. Only this fixture requires ws. Pass an unpacked
// package directory to test the distribution instead of the source tree.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

const { WebSocketServer } = createRequire(import.meta.url)('ws')
const root = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../', import.meta.url))
const { createRuntime } = await import(pathToFileURL(join(root, 'packages/dsh-plugin/runtime.mjs')).href)
const loop = '127.0.0.1'
const token = 'SYNTHETIC-ONEBOT-WS-TOKEN', key = 'SYNTHETIC-WS-MODEL-KEY'
const home = mkdtempSync(join(tmpdir(), 'soul-ws-'))
process.env.HOME=process.env.USERPROFILE=home
const configPath = join(home, 'runtime.json'), dataDir = join(home, 'data')
const prompts = [], sends = [], sessions = []
const mediaReads = [], visionCalls = [], sentVia = []
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg=='
const image = file => ({ type: 'image', data: { file } })
let rt, fixtureError, login = 0, held, delayReceipt = false, receiptId = 500, withdrawAtLogin = false
const barriers = new Map()
const listen = (server, port = 0) => new Promise((done, fail) => {
  server.once('error', fail)
  server.listen(port, loop, () => { server.off('error', fail); done(server.address().port) })
})
const close = server => new Promise(done => {
  if (!server.listening) return done()
  server.close(done)
  server.closeAllConnections()
})
const status = () => rt.status().transport
const current = () => sessions.at(-1)
async function until(check, label, timeout = 16000) {
  const limit = Date.now() + timeout
  do {
    if (fixtureError) throw fixtureError
    if (check()) return
    await sleep(20)
  } while (Date.now() < limit)
  assert.fail(label + ' timed out, transport ' + JSON.stringify(status()))
}
function holdModel(question) {
  let release
  const wait = new Promise(resolve => { release = resolve })
  const barrier = { wait, release, entered: false }
  barriers.set(question, barrier)
  return barrier
}
const model = createServer(async (req, res) => {
  try {
    assert.equal(req.url, '/v1/chat/completions')
    assert.equal(req.headers.authorization, 'Bearer ' + key)
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const { messages } = JSON.parse(Buffer.concat(chunks))
    prompts.push(messages)
    const q = messages.at(-1).content
    const barrier = barriers.get(q)
    if (barrier) { barrier.entered = true; await barrier.wait }
    if (res.destroyed) return
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({
      choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '回答' + q } }],
      usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 }
    }))
  } catch (error) {
    fixtureError ??= error
    res.destroy()
  }
})
const bridge = createServer((req, res) => { res.writeHead(404); res.end() })
const wss = new WebSocketServer({ server: bridge })
const realNow=Date.now
let offset=0
Date.now=()=>realNow()+offset
const seconds = () => Math.floor(Date.now() / 1000)
const dm = (id, text, time = seconds() + 1) => ({
  post_type: 'message', message_type: 'private', sub_type: 'friend', self_id: 2,
  user_id: 10, sender: { user_id: 10 }, message_id: id, message: text, time
})
const at = { type: 'at', data: { qq: '2' } }
const text = value => ({ type: 'text', data: { text: value } })
const group = (id, parts) => ({
  ...dm(id, parts), message_type: 'group', sub_type: 'normal', group_id: 10,
  user_id: 3, sender: { user_id: 3 }
})
const recall = id => ({
  post_type: 'notice', notice_type: 'friend_recall', self_id: 2, user_id: 10,
  message_id: id, time: seconds()
})
const post = (data, session = current()) => session.ws.send(JSON.stringify(data))
const ok = (session, echo, data) => post({ status: 'ok', retcode: 0, data, echo }, session)
wss.on('connection', (ws, req) => {
  const session = { ws, login: false, status: false }
  sessions.push(session)
  ws.on('error', () => {}) // Fault cases deliberately break the loopback socket.
  try {
    assert.equal(req.headers.authorization, 'Bearer ' + token)
    assert.equal(req.url, '/')
    // Even a syntactically valid event must wait for the two identity checks.
    post(dm(900 + sessions.length, '验证前的消息'), session)
    post(recall(9000), session)
    if (withdrawAtLogin) post({ post_type:'notice', notice_type:'group_decrease', sub_type:'leave',
      self_id:2, group_id:10, user_id:3, time:seconds() }, session)
  } catch (error) { fixtureError ??= error; ws.terminate(); return }
  ws.on('message', raw => {
    try {
      const { action, params, echo } = JSON.parse(raw)
      assert(echo != null && echo !== '', 'OneBot actions require an echo')
      if (action === 'get_login_info') {
        session.login = true
        return ok(session, echo, { user_id: login, nickname: 'Fixture' })
      }
      if (action === 'get_status') {
        session.status = true
        return ok(session, echo, { online: true, good: true })
      }
      assert(session.login && session.status && login === 2, 'unverified sender')
      if (action === 'get_image') {
        assert.equal(session, current(), 'media reads use the verified current socket')
        assert.deepEqual(params, { file: mediaReads.length ? 'ordered.png' : 'pending.png' })
        mediaReads.push({ session, echo })
        return
      }
      assert(['send_private_msg', 'send_group_msg'].includes(action), action)
      assert.equal(Number(params[action === 'send_private_msg' ? 'user_id' : 'group_id']), action==='send_group_msg' && sends.length===2 ? 12 : 10)
      assert.equal(params.auto_escape, true)
      sentVia.push(session)
      sends.push({ action, message: params.message })
      if (delayReceipt) {
        delayReceipt = false
        held = { session, echo }
        // A successful result for an unrelated request must never confirm this send.
        ok(session, 'unrelated-' + echo, { message_id: ++receiptId })
        return
      }
      ok(session, echo, { message_id: ++receiptId })
    } catch (error) { fixtureError ??= error; ws.terminate() }
  })
})
async function ready(previous) {
  await until(() => current() && current() !== previous && current().ws.readyState === 1 &&
    current().login && current().status && status()?.link === 'ready', 'verified connection')
}
async function confirmed(count, action, message) {
  await until(() => sends.length >= count && status().receipt === 'confirmed', 'confirmed reply ' + count)
  assert.equal(sends.length, count)
  assert.deepEqual(sends.at(-1), { action, message })
}
const questions = () => prompts.map(messages => messages.at(-1).content)
try {
  mkdirSync(dataDir)
  const modelPort = await listen(model)
  // Reserve an ephemeral port and leave it unserved until the client has failed once.
  const probe = createServer()
  const wsPort = await listen(probe)
  await close(probe)
  // The model already occupies this HTTP port. WS mode must not try to bind it.
  const config = {
    version: 1, dshRuntime: { enabled: true }, dataDir, ports: { onebot: modelPort },
    llm: { baseURL: 'http://' + loop + ':' + modelPort + '/v1', model: 'fixture', apiKeyEnv: 'TEST_KEY' },
    channels: { onebot: {
      transport: 'ws', wsUrlEnv: 'TEST_WS', tokenEnv: 'TEST_ADAPTER', enabled: true,
      selfId: '2', ownerId: '10', sessionId: 'demo', revision: 'fixture',
      allowedPrivateUsers: ['10'], allowOwnerContext: true, allowedGroups: ['10','12'],
      participantsInformed: true, allowModelProcessing: true, deliveryEnabled: true,
      legacyWriterStopped: true, ownerWriter: 'disabled', readOwnerStore: false,
      allowReflection: false, recoverReflection: false, initiative: { mode: 'off' },
      inbound: { images: true, quotes: true, records: false }
    } }
  }
  const scope = { context:true, impression:true, share:false, proactive:false }
  config.channels.onebot.socialPolicyPath = join(home,'social.json')
  writeFileSync(config.channels.onebot.socialPolicyPath,JSON.stringify({
    schema:1, enabled:true, revision:'policy-01', policyRevision:'fixture', selfId:'2', ownerId:'10', sessionId:'demo',
    groups:[{id:'10', version:'group-01', ownerIsMember:false, ...scope, cards:[], members:[
      {id:'3', version:'member-01', ...scope, from:Date.now()-60000, until:Date.now()+3600000, approved:[]}
    ]}]
  }))
  writeFileSync(configPath, JSON.stringify(config))
  const env = { TEST_ADAPTER: token, TEST_KEY: key, TEST_WS: 'ws://' + loop + ':' + wsPort + '/' }
  const vision = async (prompt, images, { signal }) => {
    visionCalls.push({ prompt, images, aborted: signal.aborted })
    return '一个红色像素'
  }
  rt = createRuntime({ configPath, env, vision })
  const initial = await rt.start()
  assert.equal(initial.transport?.kind, 'ws', initial.issue)
  assert.equal(initial.transport.model, 'untried')
  assert.equal(initial.transport.receipt, 'none')
  assert.equal(initial.transport.journal, 'ready')
  await until(() => status().link === 'offline', 'late start of QQ service')
  await listen(bridge, wsPort)
  await until(() => sessions.length && current().login && status().link === 'offline', 'not yet logged in')
  login = 99
  await until(() => status().link === 'mismatch', 'wrong QQ account')
  assert.equal(prompts.length + sends.length, 0)
  const wrong = current()
  await rt.stop()
  login = 2
  const offline = dm(1, '停机期间的消息', seconds() - 2)
  await rt.start()
  await ready(wrong)
  assert.equal(status().kind, 'ws')
  console.log('PASS late WS service, Bearer authentication, wrong account blocked, verified restart without HTTP listener')

  post(offline)
  const connectedSecond = seconds()
  while (seconds() === connectedSecond) await sleep(20)
  post(dm(9000, '核验阶段已撤回'))
  post(recall(2))
  post(dm(2, '原消息前已经撤回'))
  const first = dm(3, '私聊一', seconds())
  post(first)
  post(first)
  await confirmed(1, 'send_private_msg', '回答私聊一')
  assert.equal(status().model, 'responded')
  post(group(4, [text('没有提及')]))
  post(group(5, [{ type: 'at', data: { qq: '3' } }, text('提及别人')]))
  post(group(3, [at, text('群聊一')]))
  await confirmed(2, 'send_group_msg', '回答群聊一')
  assert.deepEqual(questions(), ['私聊一', '群聊一'])
  assert(!JSON.stringify(prompts.at(-1)).includes('私聊一'))
  const recalled = holdModel('生成时撤回')
  post(dm(6, '生成时撤回'))
  await until(() => recalled.entered, 'draft to recall')
  assert(JSON.stringify(prompts.at(-1)).includes('回答私聊一'))
  post(recall(6))
  // The other conversation is a barrier: its local reply proves the notice was read.
  post({...group(7, [at]),group_id:12})
  await until(() => sends.length===3 && status().receipt==='confirmed', 'local greeting')
  assert.equal(sends.at(-1).action,'send_group_msg')
  assert.match(sends.at(-1).message,/^(?:嗯？|在呢|怎么啦？|我在呀|诶，怎么了？)$/u)
  recalled.release()
  post(dm(8, '撤回之后'))
  await confirmed(4, 'send_private_msg', '回答撤回之后')
  assert(!JSON.stringify(prompts.at(-1)).includes('生成时撤回'))
  console.log('PASS fresh direct input, scoped duplicates, explicit mention, recall before input and during generation')

  const interrupted = holdModel('断线时仍在生成')
  const old = current()
  post(dm(9, '断线时仍在生成'))
  await until(() => interrupted.entered, 'draft to interrupt')
  old.ws.terminate()
  const buffered = dm(10, '断线时缓存的消息', seconds() - 1)
  await ready(old)
  post(buffered)
  post({ ...first, time: seconds() + 1 })
  post(dm(11, '重新连接'))
  await confirmed(5, 'send_private_msg', '回答重新连接')
  interrupted.release()
  assert.deepEqual(questions(), ['私聊一', '群聊一', '生成时撤回', '撤回之后', '断线时仍在生成', '重新连接'])
  console.log('PASS disconnect during model call, no stale send on new socket, no replay of buffered or duplicate input')

  delayReceipt = true
  const uncertain = dm(12, '回执丢失')
  post(uncertain)
  await until(() => held, 'send without receipt')
  const { session, echo } = held
  let pong = false
  session.ws.once('pong', () => { pong = true })
  session.ws.ping()
  await until(() => pong, 'unrelated echo barrier')
  assert.equal(status().receipt, 'pending')
  assert.equal(sends.length, 6)
  assert.equal(sends.at(-1).message, '回答回执丢失')
  session.ws.terminate()
  await until(() => status().receipt === 'unknown', 'unknown receipt after disconnect')
  await ready(session)
  ok(current(), echo, { message_id: ++receiptId })
  post({ ...uncertain, time: seconds() + 1 })
  post(dm(13, '恢复之后'))
  await confirmed(7, 'send_private_msg', '回答恢复之后')
  assert(!JSON.stringify(prompts.at(-1)).includes('回执丢失'))
  assert.equal(questions().filter(q => q === '回执丢失').length, 1)
  const previous = current()
  await rt.stop()
  await rt.start()
  await ready(previous)
  // Refresh only the timestamp so the durable duplicate check, not the reconnect
  // watermark, must reject these two previously attempted message IDs.
  post({ ...uncertain, time: seconds() + 1 })
  post({ ...first, time: seconds() + 1 })
  post(dm(14, '重启之后'))
  await confirmed(8, 'send_private_msg', '回答重启之后')
  assert.equal(questions().filter(q => q === '回执丢失' || q === '私聊一').length, 2)
  assert(!JSON.stringify(prompts.at(-1)).includes('回执丢失'))
  const summary = JSON.stringify(rt.status())
  for (const value of [token, key, env.TEST_WS, home, '回执丢失', '重启之后']) assert(!summary.includes(value))
  console.log('PASS wrong echo ignored, unknown delivery never enters private history, no retry after reconnect or restart')

  const switching = holdModel('切换账号时的旧消息')
  post(dm(15, '切换账号时的旧消息'))
  await until(() => switching.entered, 'draft before account change')
  post({ ...dm(16, '另一个账号'), self_id: 99 })
  await until(() => status().link === 'mismatch', 'account switched without disconnect')
  switching.release()
  assert(!rt.status().delivery)
  const switched = current()
  await rt.stop()
  await rt.start()
  await ready(switched)
  assert.equal(sends.length,8)
  console.log('PASS account changes during generation stop the connection without forwarding the old reply')
  offset+=46000
  post(group(20,[at,text('我喜欢猫')]))
  await confirmed(9,'send_group_msg','回答我喜欢猫')
  const pending = holdModel('你还记得我喜欢什么吗')
  offset+=46000
  post(group(21,[at,text('你还记得我喜欢什么吗')]))
  await until(() => pending.entered,'interest lookup')
  assert.match(JSON.stringify(prompts.at(-1)),/猫猫/)
  post({post_type:'notice',notice_type:'group_recall',self_id:2,group_id:10,user_id:3,message_id:20,time:seconds()})
  post(dm(22,'私聊不受影响'))
  await confirmed(10,'send_private_msg','回答私聊不受影响')
  pending.release()
  offset+=46000
  post(group(23,[at,text('我喜欢摄影')]))
  await confirmed(11,'send_group_msg','回答我喜欢摄影')
  assert.equal(rt.status().social.impression,true)
  withdrawAtLogin=true
  const beforeHeartbeat = current()
  post({post_type:'meta_event',meta_event_type:'heartbeat',self_id:2,status:{online:false,good:false}})
  await until(() => status().link === 'offline', 'offline heartbeat')
  assert(!rt.status().delivery)
  await ready(beforeHeartbeat)
  assert.equal(rt.status().social.impression,false)
  offset+=46000
  post(group(24,[at,text('你还记得我喜欢什么吗')]))
  await confirmed(12,'send_group_msg','回答你还记得我喜欢什么吗')
  assert.doesNotMatch(JSON.stringify(prompts.at(-1)),/摄影|猫猫/)
  console.log('PASS WS group recall cancels in-flight use, member departure during login removes the old scope')
  const priorPrompts = prompts.length, previousSocket = current()
  post(dm(25, [text('断线前'), image('pending.png')]))
  await until(() => mediaReads.length === 1, 'first get_image')
  assert.equal(mediaReads[0].session, previousSocket)
  previousSocket.ws.terminate()
  await ready(previousSocket)
  const liveSocket = current()
  post(dm(26, [text('看这里'), image('ordered.png'), text('是什么？')]))
  await until(() => mediaReads.length === 2, 'new connection get_image')
  assert.equal(mediaReads[1].session, liveSocket)
  assert.notEqual(mediaReads[0].echo, mediaReads[1].echo)
  // A stale response on the new socket must not complete either request.
  ok(liveSocket, mediaReads[0].echo, { base64: 'invalid' })
  let crossed = false
  liveSocket.ws.once('pong', () => { crossed = true })
  liveSocket.ws.ping()
  await until(() => crossed, 'stale media echo barrier')
  assert.equal(prompts.length, priorPrompts)
  assert.equal(visionCalls.length, 0)
  assert.equal(sends.length, 12)
  ok(liveSocket, mediaReads[1].echo, { base64: png })
  const evidence = JSON.stringify({ 本次消息: [{ 文字: '看这里' }, { 图片描述: '一个红色像素' }, { 文字: '是什么？' }] })
  await confirmed(13, 'send_private_msg', '回答' + evidence)
  assert.equal(sentVia.at(-1), liveSocket)
  assert.equal(mediaReads.length, 2)
  assert.equal(visionCalls.length, 1)
  assert.equal(visionCalls[0].aborted, false)
  assert.equal(typeof visionCalls[0].prompt, 'string')
  assert.deepEqual(visionCalls[0].images, [{ data: png, mediaType: 'image/png' }])
  assert.deepEqual(questions().slice(priorPrompts), [evidence])
  assert(!JSON.stringify(prompts.at(-1)).includes('断线前'))
  console.log('PASS authenticated WS image fetch, ordered text and image evidence, no replay or late cross-connection delivery')

  const count = sessions.length
  await rt.stop()
  await until(() => wss.clients.size === 0, 'unload closes all sockets')
  await sleep(1250)
  assert.equal(sessions.length, count)
  assert.equal(rt.status().phase, 'off')
  if (fixtureError) throw fixtureError
  console.log('PASS unload closes the verified socket and suppresses reconnect')
} finally {
  Date.now=realNow
  for (const barrier of barriers.values()) barrier.release()
  await rt?.stop()
  for (const ws of wss.clients) ws.terminate()
  await new Promise(done => wss.close(done))
  await Promise.all([close(bridge), close(model)])
  rmSync(home, { recursive: true, force: true })
}
