// Offline OneBot media transport checks. An optional argument selects an unpacked package.
import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../', import.meta.url))
const { createForward } = await import(pathToFileURL(join(root, 'packages/channels/onebot-qq/forward.mjs')).href)
const sockets = [], events = []
const small = 64 * 1024, large = 12 * 1024 * 1024
const response = (echo, data) => ({ status: 'ok', retcode: 0, data, echo })
function frame(value, bytes) {
  const raw = JSON.stringify(value)
  return raw + ' '.repeat(bytes - Buffer.byteLength(raw))
}
class Socket {
  readyState = 0
  sent = []
  constructor() { sockets.push(this) }
  open() { this.readyState = 1; this.onopen() }
  close() { this.readyState = 3; this.onclose() }
  send(raw) {
    if (this.block) throw Error('synthetic write failure')
    this.sent.push(JSON.parse(raw))
  }
  receive(value) { this.onmessage({ data: typeof value === 'string' ? value : JSON.stringify(value) }) }
  last(action) {
    const last = this.sent.at(-1)
    assert.equal(last.action, action)
    return last.echo
  }
}
let invalidations = 0
const forward = createForward({
  Socket, selfId: '2', onEvent: e => events.push(e), invalidate: () => invalidations++,
})
const file = 'a_1-22.amr', image = { file: 'ABC-456.png' }
async function authenticate(ws) {
  ws.open()
  const login = response(ws.last('get_login_info'), { user_id: 2 })
  ws.receive(frame(login, small + 1))
  await Promise.resolve()
  assert.equal(ws.sent.length, 1)
  ws.receive(login)
  await Promise.resolve()
  const status = response(ws.last('get_status'), { online: true, good: true })
  ws.receive(frame(status, small + 1))
  await Promise.resolve()
  assert.equal(forward.ready(), false)
  ws.receive(status)
  await Promise.resolve()
  assert.equal(forward.ready(), true)
}

try {
  forward.start()
  const ws = sockets[0]
  assert.equal(await forward.media('get_image', image), null)
  await authenticate(ws)
  const already = AbortSignal.abort()
  assert.equal(await forward.media('get_image', image, already), null)
  for (const action of ['get_msg', 'send_private_msg', 'get_file', 'GET_RECORD'])
    assert.equal(await forward.media(action, image), null)
  for (const bad of ['', '/x', '../x', 'file:///x', 'a.b.c', 'a'.repeat(161), 'a.' + 'x'.repeat(11),
    'base64://YQ==', 'https://example.invalid', 'x\n', {}, 123])
    assert.equal(await forward.media('get_record', { file: bad }), null)
  assert.equal(ws.sent.length, 2)

  const audio = forward.media('get_record', { file, out_format: 'wav', path: 'ignored' })
  const audioId = ws.last('get_record')
  assert.deepEqual(ws.sent.at(-1).params, { file, out_format: 'mp3' })
  const photo = forward.media('get_image', { ...image, url: 'ignored', out_format: 'ignored' })
  const imageId = ws.last('get_image')
  assert.deepEqual(ws.sent.at(-1).params, image)
  const delivery = forward.send('send_private_msg', { message: 'synthetic' })
  const receiptId = ws.last('send_private_msg')
  const dm = { post_type: 'message', self_id: 2, message: '测试' }
  ws.receive(frame(dm, small))
  ws.receive(frame(dm, small + 1))
  ws.receive(frame({ ...dm, echo: audioId }, small + 1))
  ws.receive(frame({ ...dm, data: { echo: imageId } }, small + 1))
  ws.receive({ ...dm, echo: imageId })
  assert.deepEqual(events, [dm])

  // A large pending read must never raise the limit for an unrelated receipt.
  ws.receive(frame(response(receiptId, { message_id: 1 }), small + 1))
  ws.receive(frame(response('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', {}), small + 1))
  ws.receive(frame(response(audioId, { base64: 'over' }), large + 1))
  ws.receive(frame(response(audioId, { base64: '界' }), large + 1))
  const receipt = response(receiptId, { message_id: 2 })
  ws.receive(frame(receipt, small))
  assert.deepEqual(await delivery, receipt)
  const imageResult = response(imageId, { base64: 'x'.repeat(small) })
  ws.receive(imageResult)
  assert.deepEqual(await photo, imageResult)
  const audioResult = response(audioId, { base64: 'ok' })
  ws.receive(frame(audioResult, large))
  assert.deepEqual(await audio, audioResult)
  assert.equal(invalidations, 0)

  const wrong = forward.media('get_image', image)
  ws.receive({ ...response(ws.last('get_image'), {}), self_id: 99 })
  assert.equal(await wrong, null)
  const missing = forward.media('get_image', image)
  ws.receive({ echo: ws.last('get_image'), data: {} })
  assert.equal(await missing, null)
  const failure = forward.media('get_record', { file })
  const error = { echo: ws.last('get_record'), status: 'failed', retcode: 100, data: null }
  ws.receive(error)
  assert.deepEqual(await failure, error)
  const before = ws.sent.length
  for (let i = 0; i < 130; i++) {
    const controller = new AbortController()
    const waiting = forward.media('get_image', image, controller.signal)
    assert.equal(getEventListeners(controller.signal, 'abort').length, 1)
    controller.abort()
    assert.equal(await waiting, null)
    assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
  }
  assert.equal(ws.sent.length, before + 130, 'cancelled reads must release all pending slots')
  const cancelled = ws.last('get_image')
  const next = forward.media('get_record', { file })
  ws.receive(frame(response(cancelled, {}), small + 1))
  const valid = response(ws.last('get_record'), { base64: 'new' })
  ws.receive(valid)
  assert.deepEqual(await next, valid)
  ws.block = true
  assert.equal(await forward.media('get_image', image), null)
  ws.block = false
  assert.equal(forward.ready(), true)
  assert.equal(invalidations, 0)

  const pending = forward.media('get_record', { file })
  const old = ws.last('get_record')
  ws.close()
  assert.equal(await pending, null)
  assert.equal(invalidations, 1)
  assert.equal(await forward.media('get_image', image), null)
  await sleep(550)
  const replacement = sockets[1]
  await authenticate(replacement)
  assert.equal(replacement.sent.length, 2, 'reads are never replayed')
  const fresh = forward.media('get_image', image)
  const id = replacement.last('get_image')
  ws.receive(response(id, { base64: 'old socket' }))
  replacement.receive(response(old, { base64: 'old request' }))
  replacement.receive(response(id, { base64: 'new socket' }))
  assert.equal((await fresh).data.base64, 'new socket')
  const abandoned = forward.media('get_record', { file })
  const last = replacement.last('get_record')
  replacement.receive({ post_type: 'message', self_id: 99 })
  replacement.receive(response(last, {}))
  assert.equal(await abandoned, null)
  assert.equal(forward.link(), 'mismatch')
  assert.equal(invalidations, 2)
  assert.deepEqual(events, [dm])
  console.log('OneBot inbound media WebSocket checks passed')
} finally {
  forward.stop()
}
