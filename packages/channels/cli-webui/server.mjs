// Zero-dependency localhost WebUI & inspector for agent-soul ("our own lightweight fish-soul shell").
// Serves a self-contained single-page HTML chat + live memory/state/mind/P2/budget inspector.
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { ensureDataDirs, loadConfig } from '../../shared/config.mjs'
import { SoulOrchestrator } from '../core-protocol/index.mjs'

function sendJson(res, code, obj) {
  const s = JSON.stringify(obj)
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(s) })
  res.end(s)
}

async function readBody(req) {
  const chunks = []
  for await (const c of req) chunks.push(c)
  if (!chunks.length) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(3000) })
  return res.ok ? await res.json() : null
}

function renderHtml(personaName) {
  const safeName = String(personaName || 'SoulAgent').replace(/[<>&"]/g, '')
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${safeName} · agent-soul</title>
<style>
  :root { --bg:#0d1117; --panel:#161b22; --border:#30363d; --text:#e6edf3; --muted:#8b949e; --accent:#58a6ff; --ok:#3fb950; --warn:#d29922; --bad:#f85149; }
  * { box-sizing:border-box; }
  body { margin:0; font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif; background:var(--bg); color:var(--text); height:100vh; display:grid; grid-template-columns:1fr 340px; }
  @media (max-width:900px) { body { grid-template-columns:1fr; grid-template-rows:1fr 260px; } }
  .chat { display:flex; flex-direction:column; border-right:1px solid var(--border); min-height:0; }
  header { padding:12px 16px; border-bottom:1px solid var(--border); display:flex; align-items:center; justify-content:space-between; background:var(--panel); }
  header h1 { margin:0; font-size:15px; font-weight:600; }
  .badge { font-size:11px; padding:2px 8px; border-radius:999px; border:1px solid var(--border); color:var(--muted); }
  .badge.ok { color:var(--ok); border-color:rgba(63,185,80,.4); }
  .badge.bad { color:var(--bad); border-color:rgba(248,81,73,.4); }
  #msgs { flex:1; overflow-y:auto; padding:16px; display:flex; flex-direction:column; gap:10px; }
  .msg { max-width:82%; padding:10px 13px; border-radius:12px; line-height:1.5; white-space:pre-wrap; word-break:break-word; font-size:14px; }
  .msg.user { align-self:flex-end; background:#1f6feb; color:#fff; }
  .msg.bot { align-self:flex-start; background:var(--panel); border:1px solid var(--border); }
  .msg .meta { font-size:11px; color:rgba(255,255,255,.65); margin-top:4px; }
  .msg.bot .meta { color:var(--muted); }
  form { display:flex; gap:8px; padding:12px; border-top:1px solid var(--border); background:var(--panel); }
  input, button, select { font:inherit; }
  #input { flex:1; background:var(--bg); color:var(--text); border:1px solid var(--border); border-radius:8px; padding:9px 12px; outline:none; }
  #input:focus { border-color:var(--accent); }
  button { background:var(--accent); color:#0d1117; border:0; border-radius:8px; padding:9px 16px; font-weight:600; cursor:pointer; }
  button.sec { background:transparent; color:var(--text); border:1px solid var(--border); padding:6px 10px; font-size:12px; }
  aside { display:flex; flex-direction:column; background:var(--panel); min-height:0; overflow-y:auto; padding:14px; gap:12px; }
  .card { background:var(--bg); border:1px solid var(--border); border-radius:10px; padding:10px 12px; font-size:12px; }
  .card h2 { margin:0 0 6px; font-size:12px; color:var(--muted); font-weight:600; text-transform:uppercase; letter-spacing:.04em; display:flex; justify-content:space-between; }
  .kv { display:flex; justify-content:space-between; margin:3px 0; }
  pre { margin:6px 0 0; white-space:pre-wrap; word-break:break-word; font-size:11px; color:#c9d1d9; }
</style>
</head>
<body>
<section class="chat">
  <header>
    <h1>${safeName} <span style="color:var(--muted);font-weight:400">/ agent-soul</span></h1>
    <div style="display:flex;gap:8px;align-items:center">
      <label style="font-size:12px;color:var(--muted)"><input type="checkbox" id="isGroup" /> Group mode</label>
      <span id="healthBadge" class="badge">checking…</span>
    </div>
  </header>
  <div id="msgs"></div>
  <form id="form">
    <input id="input" autocomplete="off" placeholder="Say something (or type /stop to trigger emergency STOP)..." />
    <button type="submit">Send</button>
  </form>
</section>
<aside>
  <div class="card">
    <h2>Runtime <button class="sec" type="button" onclick="loadStatus()">Refresh</button></h2>
    <div id="statusBox">loading…</div>
  </div>
  <div class="card">
    <h2>State &amp; Mind</h2>
    <pre id="stateBox">-</pre>
    <pre id="mindBox">-</pre>
  </div>
  <div class="card">
    <h2>Quick Remember</h2>
    <div style="display:flex;gap:6px;margin-top:6px">
      <input id="memInput" placeholder="Fact to save…" style="flex:1;background:var(--panel);color:var(--text);border:1px solid var(--border);border-radius:6px;padding:6px 8px;font-size:12px" />
      <button class="sec" type="button" onclick="saveMem()">Save</button>
    </div>
  </div>
  <div class="card">
    <h2>Last Turn Context</h2>
    <pre id="ctxBox">Send a message to inspect injected core / memory / P2 hints.</pre>
  </div>
</aside>
<script>
const msgs = document.getElementById('msgs');
function addMsg(role, text, meta) {
  const el = document.createElement('div');
  el.className = 'msg ' + (role === 'user' ? 'user' : 'bot');
  el.textContent = text;
  if (meta) { const m = document.createElement('div'); m.className = 'meta'; m.textContent = meta; el.appendChild(m); }
  msgs.appendChild(el);
  msgs.scrollTop = msgs.scrollHeight;
}
async function loadStatus() {
  const r = await fetch('/api/status').then(x => x.json()).catch(() => null);
  const badge = document.getElementById('healthBadge');
  if (!r || !r.memoryd) { badge.textContent = 'degraded'; badge.className = 'badge bad'; return; }
  badge.textContent = r.stop?.stopped ? 'STOPPED' : 'online';
  badge.className = 'badge ' + (r.stop?.stopped ? 'bad' : 'ok');
  document.getElementById('statusBox').innerHTML =
    '<div class="kv"><span>Memories</span><b>' + (r.stats?.memories ?? '-') + '</b></div>' +
    '<div class="kv"><span>Open loops</span><b>' + (r.stats?.mind?.openLoops ?? '-') + '</b></div>' +
    '<div class="kv"><span>Budget used</span><b>' + (r.budget?.used ?? 0) + ' / ' + (r.budget?.cap ?? 0) + '</b></div>' +
    '<div class="kv"><span>LLM ready</span><b>' + (r.guard?.upstream?.hasKey ? 'yes' : 'offline preview') + '</b></div>';
  document.getElementById('stateBox').textContent = r.state?.text || '(no state hint)';
  document.getElementById('mindBox').textContent = r.mind?.text || '(no working mind yet)';
}
async function loadHistory() {
  const r = await fetch('/api/history').then(x => x.json()).catch(() => null);
  if (!r?.items) return;
  msgs.innerHTML = '';
  for (const m of r.items) addMsg(m.is_self ? 'bot' : 'user', m.content, new Date(m.at).toLocaleTimeString());
}
async function saveMem() {
  const el = document.getElementById('memInput');
  const content = el.value.trim();
  if (!content) return;
  await fetch('/api/remember', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ content }) });
  el.value = '';
  loadStatus();
}
document.getElementById('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const inp = document.getElementById('input');
  const text = inp.value.trim();
  if (!text) return;
  inp.value = '';
  addMsg('user', text, new Date().toLocaleTimeString());
  const isGroup = document.getElementById('isGroup').checked;
  const r = await fetch('/api/chat', {
    method:'POST',
    headers:{'content-type':'application/json'},
    body:JSON.stringify({ text, isGroup }),
  }).then(x => x.json()).catch(err => ({ mode:'error', reply:String(err) }));
  addMsg('bot', r.reply || '(empty)', r.mode + ' · ' + (r.latencyMs ?? 0) + 'ms');
  document.getElementById('ctxBox').textContent = JSON.stringify({ context: r.context, p2: r.details?.p2Text || '' }, null, 2);
  loadStatus();
});
loadHistory();
loadStatus();
setInterval(loadStatus, 15000);
</script>
</body>
</html>`
}

export function createWebUiServer(cfg = null, opts = {}) {
  const appCfg = cfg ?? loadConfig()
  ensureDataDirs(appCfg)
  const orchestrator = opts.orchestrator ?? new SoulOrchestrator(appCfg, opts)
  const memorydUrl = orchestrator.memorydUrl
  const guardUrl = orchestrator.guardUrl
  const ownerId = appCfg.persona?.ownerId || 'user:owner'
  const channelId = 'webui:local'

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://127.0.0.1:${appCfg.ports.webUi}`)
    try {
      if (req.method === 'GET' && url.pathname === '/') {
        const html = renderHtml(appCfg.persona?.name)
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-length': Buffer.byteLength(html) })
        return res.end(html)
      }
      if (req.method === 'GET' && url.pathname === '/health') {
        return sendJson(res, 200, { ok: true, name: 'agent-soul-webui', pid: process.pid })
      }
      if (req.method === 'GET' && url.pathname === '/api/status') {
        const [memoryd, stats, state, mind, guard, budget, stop] = await Promise.all([
          getJson(`${memorydUrl}/health`).catch(() => null),
          getJson(`${memorydUrl}/stats`).catch(() => null),
          getJson(`${memorydUrl}/state/hint`).catch(() => null),
          getJson(`${memorydUrl}/mind/hint`).catch(() => null),
          getJson(`${guardUrl}/health`).catch(() => null),
          getJson(`${guardUrl}/v1/brain/budget`).catch(() => null),
          getJson(`${guardUrl}/v1/brain/stop`).catch(() => null),
        ])
        return sendJson(res, 200, { memoryd, stats, state, mind, guard, budget, stop })
      }
      if (req.method === 'GET' && url.pathname === '/api/history') {
        const items = orchestrator.archive.recent(channelId, 40)
        return sendJson(res, 200, { items })
      }
      if (req.method === 'POST' && url.pathname === '/api/chat') {
        const b = await readBody(req)
        const out = await orchestrator.handle({
          channel: 'webui',
          channelId: b.isGroup ? 'webui:group' : channelId,
          userId: b.userId || ownerId,
          who: appCfg.persona?.ownerName || 'Owner',
          isGroup: b.isGroup === true,
          text: b.text,
        })
        return sendJson(res, 200, out)
      }
      if (req.method === 'POST' && url.pathname === '/api/remember') {
        const b = await readBody(req)
        const r = await fetch(`${memorydUrl}/remember`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ content: b.content, kind: b.kind || 'fact', visibility: b.visibility || 'normal', ownerId }),
          signal: AbortSignal.timeout(5000),
        })
        return sendJson(res, r.status, await r.json().catch(() => ({})))
      }
      if (req.method === 'POST' && url.pathname === '/api/recall') {
        const b = await readBody(req)
        const r = await fetch(`${memorydUrl}/recall`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ query: b.query, ownerId, group: b.group === true, topK: b.topK ?? 6 }),
          signal: AbortSignal.timeout(5000),
        })
        return sendJson(res, r.status, await r.json().catch(() => ({})))
      }
      if (req.method === 'GET' && url.pathname === '/api/p2') {
        const q = url.searchParams.get('q') || ''
        const r = await fetch(`${memorydUrl}/p2/hint?${new URLSearchParams({ q })}`, { signal: AbortSignal.timeout(5000) })
        return sendJson(res, r.status, await r.json().catch(() => ({})))
      }
      return sendJson(res, 404, { error: 'not_found' })
    } catch (err) {
      return sendJson(res, 500, { error: 'internal', message: String(err?.message || err) })
    }
  })

  return { server, orchestrator, cfg: appCfg }
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  const cfg = loadConfig()
  const { server } = createWebUiServer(cfg)
  const host = process.env.SOUL_WEBUI_HOST || cfg.channels?.webUi?.host || '127.0.0.1'
  const port = Number(process.env.SOUL_WEBUI_PORT || cfg.ports.webUi || 8780)
  server.listen(port, host, () => {
    console.log(`agent-soul webui listening on http://${host}:${port}`)
  })
}
