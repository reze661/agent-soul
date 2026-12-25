// OneBot 11 forward WebSocket, combined event/API endpoint. A connection
// owns its echoes. Only connectivity probes may be repeated after a failure.
import { randomUUID } from 'node:crypto'

const ok = r => r?.status === 'ok' && r.retcode === 0
const account = value => (typeof value === 'string' || Number.isSafeInteger(value)) &&
  /^[1-9]\d{0,15}$/.test(value) && Number.isSafeInteger(Number(value)) ? String(value) : ''
const defer = (fn, ms) => setTimeout(fn, ms).unref()
const fileId = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,159}(?:\.[a-zA-Z0-9]{1,10})?$/
const maxFrame = 64 * 1024, maxMedia = 12 * 1024 * 1024

export function createForward({ url, token, selfId, onEvent, invalidate, Socket = WebSocket }) {
  let current = null, stopped = false, state = 'inactive', retry, failures = 0
  function lost(conn, reason = 'offline') {
    if (conn !== current) return
    current = null
    state = stopped ? 'inactive' : reason
    clearTimeout(conn.openTimer)
    clearTimeout(conn.probeTimer)
    for (const { complete } of conn.pending.values()) complete(null)
    if (conn.ready) invalidate()
    try { conn.socket?.close() } catch {}
    if (stopped || reason === 'mismatch') return
    const delay = Math.min(10000, 500 * 2 ** Math.min(failures++, 5))
    retry = defer(connect, delay)
  }
  function request(conn, action, params, media = false, signal) {
    if (signal?.aborted || !conn || conn !== current || conn.socket.readyState !== 1 || conn.pending.size >= 128) return Promise.resolve(null)
    return new Promise(resolve => {
      const echo = randomUUID()
      const abort = () => complete(null)
      const complete = value => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
        conn.pending.delete(echo)
        resolve(value)
      }
      const timer = defer(() => complete(null), 5000)
      conn.pending.set(echo, { complete, media })
      signal?.addEventListener('abort', abort, { once: true })
      try { conn.socket.send(JSON.stringify({ action, params, echo })) }
      catch { if (media) complete(null); else lost(conn) }
    })
  }
  async function media(action, params, signal) {
    const conn = current, file = params?.file
    if (!conn?.ready || !['get_image', 'get_record'].includes(action) ||
        typeof file !== 'string' || !fileId.test(file)) return null
    const fields = action === 'get_record' ? { file, out_format: 'mp3' } : { file }
    const result = await request(conn, action, fields, true, signal)
    return conn.live() && !signal?.aborted ? result : null
  }
  async function verify(conn) {
    const login = await request(conn, 'get_login_info', {})
    if (conn !== current) return
    const id = account(login?.data?.user_id)
    if (!ok(login) || !id) return lost(conn)
    if (id !== selfId) return lost(conn, 'mismatch')
    const result = await request(conn, 'get_status', {})
    if (conn !== current) return
    if (!ok(result) || result.data?.online !== true || result.data?.good !== true) return lost(conn)
    if (!conn.ready) {
      conn.since = Date.now()
      conn.ready = true
      failures = 0
      state = 'ready'
      // While authenticating, retain only withdrawal identifiers, never messages.
      for (const notice of conn.recalls) void onEvent(notice, conn.live, conn.since)
      conn.recalls.length = 0
    }
    conn.probeTimer = defer(() => void verify(conn), 30000)
  }
  function connect() {
    if (stopped || current || state === 'mismatch') return
    const conn = current = { pending: new Map(), ready: false, recalls: [] }
    state = 'connecting'
    try {
      const ws = conn.socket = new Socket(url, { headers: { Authorization: 'Bearer ' + token } })
      conn.live = () => current === conn && ws.readyState === 1
      conn.openTimer = defer(() => lost(conn), 5000)
      ws.onclose = ws.onerror = () => lost(conn)
      ws.onopen = () => {
        if (current !== conn) return
        clearTimeout(conn.openTimer)
        state = 'verifying'
        void verify(conn)
      }
      ws.onmessage = ({ data }) => {
        if (conn !== current || typeof data !== 'string' || data.length > maxMedia) return
        const bytes = Buffer.byteLength(data)
        if (bytes > maxMedia) return
        // Check the live echo before parsing a large body. The parsed envelope
        // must independently match that same request and cannot be an event.
        let largeEcho
        if (bytes > maxFrame) {
          if (!conn.ready || !conn.pending.size) return
          largeEcho = /"echo"\s*:\s*"([a-f0-9-]{36})"/.exec(data)?.[1]
          if (!conn.pending.get(largeEcho)?.media || /"post_type"\s*:/.test(data)) return
        }
        let event
        try { event = JSON.parse(data) } catch { return }
        if (!event || typeof event !== 'object' || Array.isArray(event)) return
        if (largeEcho && event.echo !== largeEcho) return
        if ('echo' in event) {
          if ('post_type' in event || typeof event.echo !== 'string') return
          const pending = conn.pending.get(event.echo)
          if (pending?.media && (typeof event.status !== 'string' || !Number.isSafeInteger(event.retcode) ||
              !('data' in event) || ('self_id' in event && account(event.self_id) !== selfId))) return pending.complete(null)
          pending?.complete(event)
          return
        }
        const id = account(event.self_id)
        if (event.post_type && id && id !== selfId) return lost(conn, 'mismatch')
        if (!conn.ready) {
          if (id === selfId && event.post_type === 'notice' && ['friend_recall','group_recall','group_decrease'].includes(event.notice_type)) {
            if (conn.recalls.length >= 256) return lost(conn)
            const { post_type, notice_type, self_id, group_id, user_id, message_id } = event
            conn.recalls.push({ post_type, notice_type, self_id, group_id, user_id, message_id })
          }
          return
        }
        if (event.post_type === 'meta_event') {
          if (event.status?.online === false || event.status?.good === false ||
              (event.meta_event_type === 'lifecycle' && event.sub_type === 'disable')) lost(conn)
          return
        }
        if (id !== selfId || !['message','notice'].includes(event.post_type)) return
        void onEvent(event, conn.live, conn.since)
      }
    } catch { lost(conn) }
  }
  return {
    start: connect,
    media,
    ready: () => state === 'ready' && current?.socket.readyState === 1,
    link: () => state,
    send: (action, params) => current?.ready ? request(current, action, params) : Promise.resolve(null),
    stop() {
      stopped = true
      clearTimeout(retry)
      if (current) lost(current)
      state = 'inactive'
    },
  }
}
