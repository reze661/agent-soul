// Self-contained zero-dependency Chinese visual Soul Console HTML/CSS/JS.
// Designed as a clean management dashboard (not a bare chat app):
// Overview, Memories, Core Identity, State & Mind, P2 Corpus, Harness Integrations, Backups & Sandbox.
export function renderConsoleHtml(personaName) {
  const safeName = String(personaName || 'SoulAgent').replace(/[<>&"]/g, '')
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${safeName} · Agent Soul 控制台</title>
<style>
  :root {
    --bg:#0b0f14; --sidebar:#11161d; --panel:#161d26; --panel2:#1c2530;
    --border:#2a3441; --text:#e8eef5; --muted:#8fa0b3;
    --accent:#58a6ff; --accentBg:rgba(88,166,255,.14);
    --ok:#3fb950; --okBg:rgba(63,185,80,.14);
    --warn:#d29922; --warnBg:rgba(210,153,34,.14);
    --bad:#f85149; --badBg:rgba(248,81,73,.14);
    --radius:12px;
  }
  * { box-sizing:border-box; }
  body { margin:0; font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif; background:var(--bg); color:var(--text); height:100vh; display:grid; grid-template-columns:220px 1fr; overflow:hidden; }
  aside.nav { background:var(--sidebar); border-right:1px solid var(--border); display:flex; flex-direction:column; padding:16px 12px; gap:6px; }
  .brand { padding:6px 10px 14px; border-bottom:1px solid var(--border); margin-bottom:6px; }
  .brand h1 { margin:0; font-size:16px; font-weight:700; letter-spacing:.01em; }
  .brand p { margin:4px 0 0; font-size:12px; color:var(--muted); }
  .nav button { text-align:left; background:transparent; color:var(--muted); border:1px solid transparent; padding:9px 12px; border-radius:9px; font-size:13px; cursor:pointer; display:flex; align-items:center; justify-content:space-between; }
  .nav button:hover { background:var(--panel); color:var(--text); }
  .nav button.active { background:var(--accentBg); color:var(--accent); border-color:rgba(88,166,255,.32); font-weight:600; }
  .nav .foot { margin-top:auto; padding:10px; border-top:1px solid var(--border); font-size:12px; color:var(--muted); display:flex; flex-direction:column; gap:6px; }
  main { overflow-y:auto; padding:22px 26px 40px; min-width:0; }
  .page-head { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:18px; flex-wrap:wrap; }
  .page-head h2 { margin:0; font-size:20px; font-weight:700; }
  .page-head .sub { font-size:13px; color:var(--muted); margin-top:3px; }
  .grid { display:grid; gap:14px; }
  .g4 { grid-template-columns:repeat(auto-fit,minmax(180px,1fr)); }
  .g2 { grid-template-columns:repeat(auto-fit,minmax(320px,1fr)); }
  .card { background:var(--panel); border:1px solid var(--border); border-radius:var(--radius); padding:16px; }
  .card h3 { margin:0 0 10px; font-size:14px; font-weight:600; display:flex; align-items:center; justify-content:space-between; gap:8px; }
  .stat { font-size:26px; font-weight:700; margin-top:4px; }
  .muted { color:var(--muted); font-size:12px; }
  .badge { display:inline-block; font-size:11px; padding:2px 8px; border-radius:999px; border:1px solid var(--border); color:var(--muted); }
  .badge.ok { color:var(--ok); background:var(--okBg); border-color:rgba(63,185,80,.35); }
  .badge.warn { color:var(--warn); background:var(--warnBg); border-color:rgba(210,153,34,.35); }
  .badge.bad { color:var(--bad); background:var(--badBg); border-color:rgba(248,81,73,.35); }
  .badge.info { color:var(--accent); background:var(--accentBg); border-color:rgba(88,166,255,.35); }
  button.btn { background:var(--panel2); color:var(--text); border:1px solid var(--border); padding:7px 13px; border-radius:8px; font:inherit; font-size:13px; cursor:pointer; }
  button.btn:hover { border-color:var(--accent); }
  button.btn.primary { background:var(--accent); color:#0b0f14; border-color:var(--accent); font-weight:600; }
  button.btn.danger { background:var(--badBg); color:var(--bad); border-color:rgba(248,81,73,.4); }
  button.btn.sm { padding:4px 9px; font-size:12px; }
  input, select, textarea { background:var(--bg); color:var(--text); border:1px solid var(--border); border-radius:8px; padding:8px 10px; font:inherit; font-size:13px; outline:none; }
  input:focus, select:focus, textarea:focus { border-color:var(--accent); }
  textarea { width:100%; resize:vertical; line-height:1.5; }
  .row { display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
  .bar { height:8px; border-radius:999px; background:var(--bg); border:1px solid var(--border); overflow:hidden; margin-top:6px; }
  .bar > i { display:block; height:100%; background:var(--accent); }
  .bar.ok > i { background:var(--ok); }
  .bar.warn > i { background:var(--warn); }
  table { width:100%; border-collapse:collapse; font-size:13px; }
  th, td { text-align:left; padding:9px 8px; border-bottom:1px solid var(--border); vertical-align:top; }
  th { color:var(--muted); font-size:12px; font-weight:600; }
  tr:last-child td { border-bottom:none; }
  pre.code { background:var(--bg); border:1px solid var(--border); border-radius:8px; padding:12px; overflow-x:auto; font-size:12px; line-height:1.45; margin:8px 0 0; white-space:pre-wrap; word-break:break-word; }
  .hidden { display:none !important; }
  #toast { position:fixed; right:20px; bottom:20px; background:var(--panel2); border:1px solid var(--accent); color:var(--text); padding:10px 14px; border-radius:10px; font-size:13px; opacity:0; pointer-events:none; transition:opacity .2s; max-width:380px; }
  #toast.show { opacity:1; }
  .sandbox-log { max-height:300px; overflow-y:auto; display:flex; flex-direction:column; gap:8px; margin-bottom:10px; }
  .bubble { padding:9px 12px; border-radius:10px; font-size:13px; white-space:pre-wrap; line-height:1.5; border:1px solid var(--border); background:var(--bg); }
  .bubble.user { background:var(--accentBg); border-color:rgba(88,166,255,.35); align-self:flex-end; max-width:85%; }
  .bubble.bot { align-self:flex-start; max-width:92%; }
  @media (max-width:820px) { body { grid-template-columns:1fr; grid-template-rows:auto 1fr; } aside.nav { flex-direction:row; overflow-x:auto; padding:8px; } .brand, .nav .foot { display:none; } }
</style>
</head>
<body>
<aside class="nav">
  <div class="brand">
    <h1>Agent Soul</h1>
    <p>${safeName} · 灵魂控制台</p>
  </div>
  <button data-tab="overview" class="active">总览与安全</button>
  <button data-tab="memories">记忆管理</button>
  <button data-tab="core">人格认同</button>
  <button data-tab="state">状态与心境</button>
  <button data-tab="p2">语料与梗库</button>
  <button data-tab="integrations">宿主接入</button>
  <button data-tab="backups">备份与沙盒</button>
  <div class="foot">
    <div>状态：<span id="sideBadge" class="badge">检测中</span></div>
    <div id="sideMem" class="muted">记忆：-</div>
    <div id="sideCap" class="muted">预算：-</div>
  </div>
</aside>

<main>
  <!-- 1. Overview -->
  <section id="tab-overview">
    <div class="page-head">
      <div><h2>总览与安全刹车</h2><div class="sub">监控记忆引擎、Token 预算、急停状态与上游 LLM 连通性</div></div>
      <div class="row">
        <button class="btn" onclick="loadAll()">刷新数据</button>
        <button class="btn primary" onclick="testLlm()">测试 LLM 连通</button>
        <button class="btn danger" onclick="triggerStop()">触发急停 STOP</button>
      </div>
    </div>
    <div class="grid g4" id="ovCards"></div>
    <div class="grid g2" style="margin-top:14px">
      <div class="card">
        <h3>日 Token 预算 <span id="ovBudgetBadge" class="badge">-</span></h3>
        <div class="muted" id="ovBudgetText">-</div>
        <div class="bar ok"><i id="ovBudgetBar" style="width:0%"></i></div>
        <div class="muted" style="margin-top:10px" id="ovUpstream">-</div>
      </div>
      <div class="card">
        <h3>急停开关（STOP） <span id="ovStopBadge" class="badge">-</span></h3>
        <div class="muted" id="ovStopText">-</div>
        <div class="muted" style="margin-top:10px">安全原则：急停触发后立即熔断所有上游 LLM 调用，且不提供远程自动解除接口；恢复需人工删除对应 <code>STOP</code> 文件。</div>
      </div>
    </div>
    <div class="card" style="margin-top:14px" id="llmProbeCard">
      <h3>最近一次连通测试结果</h3>
      <pre class="code" id="llmProbeOut">点击右上角「测试 LLM 连通」发起一次最小探测。</pre>
    </div>
  </section>

  <!-- 2. Memories -->
  <section id="tab-memories" class="hidden">
    <div class="page-head">
      <div><h2>记忆管理</h2><div class="sub">搜索、筛选、新增与软遗忘（保留历史审计记录，不物理删除）</div></div>
    </div>
    <div class="card" style="margin-bottom:14px">
      <h3>新增一条记忆</h3>
      <div class="row">
        <input id="memNewText" placeholder="输入明确事实，例如：主人喜欢喝冰美式" style="flex:2;min-width:220px" />
        <select id="memNewVis">
          <option value="normal">普通（群聊可见）</option>
          <option value="private">私密（仅私聊主人）</option>
        </select>
        <select id="memNewKind">
          <option value="fact">fact（事实）</option>
          <option value="preference">preference（偏好）</option>
          <option value="event">event（事件）</option>
        </select>
        <button class="btn primary" onclick="addMemory()">保存</button>
      </div>
    </div>
    <div class="card">
      <div class="row" style="margin-bottom:12px">
        <input id="memQ" placeholder="搜索关键词..." style="flex:1;min-width:180px" />
        <select id="memStatus">
          <option value="active">生效中</option>
          <option value="forgotten">已遗忘</option>
          <option value="all">全部</option>
        </select>
        <select id="memVis">
          <option value="">全部可见性</option>
          <option value="normal">normal</option>
          <option value="private">private</option>
        </select>
        <button class="btn" onclick="loadMemories()">查询</button>
      </div>
      <table>
        <thead><tr><th>内容</th><th>类型</th><th>可见性</th><th>归属</th><th>操作</th></tr></thead>
        <tbody id="memRows"></tbody>
      </table>
    </div>
  </section>

  <!-- 3. Core Identity -->
  <section id="tab-core" class="hidden">
    <div class="page-head">
      <div><h2>人格认同（core_blocks）</h2><div class="sub">带版本控制与回滚；values 为钉死底线块，默认禁止修改</div></div>
      <button class="btn" onclick="loadCore()">刷新</button>
    </div>
    <div class="grid g2" id="coreGrid"></div>
  </section>

  <!-- 4. State & Mind -->
  <section id="tab-state" class="hidden">
    <div class="page-head">
      <div><h2>状态、心境与未完结事项</h2><div class="sub">内在倾向仅作语气暗示（不超过 60 字），不让 Agent 机器人式汇报情绪</div></div>
      <button class="btn" onclick="loadState()">刷新</button>
    </div>
    <div class="grid g2">
      <div class="card">
        <h3>当前内在状态</h3>
        <div class="muted" id="stateHintLine" style="margin-bottom:12px">-</div>
        <div id="stateBars"></div>
      </div>
      <div class="card">
        <h3>当前心境（working_mind）</h3>
        <pre class="code" id="mindBox">暂无 working_mind 记录</pre>
      </div>
    </div>
    <div class="card" style="margin-top:14px">
      <h3>未完结事项（open_loops）</h3>
      <div class="row" style="margin-bottom:10px">
        <input id="loopTitle" placeholder="新增一个惦记/待跟进事项..." style="flex:1;min-width:200px" />
        <button class="btn primary" onclick="addLoop()">添加</button>
      </div>
      <table>
        <thead><tr><th>标题</th><th>类型</th><th>状态</th><th>操作</th></tr></thead>
        <tbody id="loopRows"></tbody>
      </table>
    </div>
  </section>

  <!-- 5. P2 Corpus & Meme -->
  <section id="tab-p2" class="hidden">
    <div class="page-head">
      <div><h2>P2 语料与梗百科</h2><div class="sub">外部语料与个人记忆物理隔离；严肃情绪/隐私/安全场景自动跳过玩梗</div></div>
      <button class="btn" onclick="loadP2()">刷新统计</button>
    </div>
    <div class="grid g4" id="p2Cards"></div>
    <div class="grid g2" style="margin-top:14px">
      <div class="card">
        <h3>在线测试检索与门禁</h3>
        <div class="row" style="margin-bottom:8px">
          <input id="p2TestQ" placeholder="试试：下雨忘带伞 / 典中典 / 今天好难受崩溃了" style="flex:1" />
          <select id="p2TestMode">
            <option value="both">both</option>
            <option value="style">style</option>
            <option value="meme">meme</option>
          </select>
          <button class="btn primary" onclick="testP2()">测试</button>
        </div>
        <pre class="code" id="p2TestOut">输入一句话，查看是否命中风格参考/梗词条或触发严肃避让。</pre>
      </div>
      <div class="card">
        <h3>快速导入 JSONL / JSON 语料</h3>
        <div class="row" style="margin-bottom:8px">
          <input id="p2SrcId" value="user-import" placeholder="来源 ID" style="width:160px" />
          <label class="muted"><input type="checkbox" id="p2AllowStyle" checked /> 允许作为接话风格</label>
        </div>
        <textarea id="p2ImportText" rows="5" placeholder='每行一条 JSON，例如：&#10;{"kind":"post","content":"典中典 | 别名：dzd | 释义：形容非常典型的槽点","tone_tier":"knowledge_only"}'></textarea>
        <div class="row" style="margin-top:8px;justify-content:flex-end">
          <button class="btn primary" onclick="importP2()">导入并自动分级</button>
        </div>
        <pre class="code hidden" id="p2ImportOut"></pre>
      </div>
    </div>
  </section>

  <!-- 6. Harness Integrations -->
  <section id="tab-integrations" class="hidden">
    <div class="page-head">
      <div><h2>宿主接入向导（Harness 插件化）</h2><div class="sub">同一个灵魂底座，按需接入 DSH、Claude Code、Codex、Cursor、OpenCode 或任意 MCP 客户端</div></div>
    </div>
    <div class="grid g2" id="intGrid"></div>
  </section>

  <!-- 7. Backups & Debug Sandbox -->
  <section id="tab-backups" class="hidden">
    <div class="page-head">
      <div><h2>备份恢复与调试沙盒</h2><div class="sub">SQLite 在线一致快照（VACUUM INTO + SHA-256 + 临时恢复校验）</div></div>
      <button class="btn primary" onclick="runBackupNow()">立即创建校验备份</button>
    </div>
    <div class="card" style="margin-bottom:14px">
      <h3>历史快照</h3>
      <table>
        <thead><tr><th>快照名</th><th>创建时间</th><th>包含文件</th></tr></thead>
        <tbody id="bakRows"></tbody>
      </table>
    </div>
    <div class="card">
      <h3>调试沙盒（仅用于验证上下文注入，非主聊天应用）</h3>
      <div class="row" style="margin-bottom:8px">
        <label class="muted"><input type="checkbox" id="sbGroup" /> 模拟群聊隔离（隐藏 private 记忆）</label>
      </div>
      <div class="sandbox-log" id="sbLog"></div>
      <div class="row">
        <input id="sbInput" placeholder="输入测试句，观察核心设定、记忆命中与 P2 避让..." style="flex:1" />
        <button class="btn primary" onclick="sendSandbox()">发送测试</button>
      </div>
      <pre class="code" id="sbCtx">发送一条消息查看组装细节。</pre>
    </div>
  </section>
</main>

<div id="toast"></div>
<script>
const $ = (id) => document.getElementById(id);
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function toast(msg, err) {
  const el = $('toast'); el.textContent = msg;
  el.style.borderColor = err ? 'var(--bad)' : 'var(--accent)';
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2600);
}
async function api(url, opts) {
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
  return data;
}

document.querySelectorAll('.nav button[data-tab]').forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll('.nav button[data-tab]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const t = btn.dataset.tab;
    document.querySelectorAll('main > section').forEach((s) => s.classList.toggle('hidden', s.id !== 'tab-' + t));
    if (t === 'memories') loadMemories();
    if (t === 'core') loadCore();
    if (t === 'state') loadState();
    if (t === 'p2') loadP2();
    if (t === 'integrations') loadIntegrations();
    if (t === 'backups') loadBackups();
  };
});

async function loadAll() {
  const r = await api('/api/status').catch(() => null);
  if (!r || !r.memoryd) {
    $('sideBadge').textContent = '异常'; $('sideBadge').className = 'badge bad';
    return;
  }
  const stopped = Boolean(r.stop?.stopped);
  $('sideBadge').textContent = stopped ? '已急停' : '运行中';
  $('sideBadge').className = 'badge ' + (stopped ? 'bad' : 'ok');
  $('sideMem').textContent = '记忆：' + (r.stats?.memories ?? 0) + ' 条';
  $('sideCap').textContent = '预算：' + (r.budget?.used ?? 0) + ' / ' + (r.budget?.cap ?? 0);

  $('ovCards').innerHTML =
    card('核心记忆库', r.stats?.memories ?? 0, 'core-memoryd ' + (r.memoryd.ok ? '在线' : '离线')) +
    card('未完结事项', r.stats?.mind?.openLoops ?? 0, 'open_loops 活跃条数') +
    card('表达库 / 心境版', (r.stats?.mind?.expressions ?? 0) + ' / ' + (r.stats?.mind?.workingMindVersions ?? 0), 'expressions / working_mind') +
    card('LLM 状态', r.guard?.upstream?.hasKey ? '已配置' : '离线预览', r.guard?.upstream?.model || '未填模型');

  const used = r.budget?.used ?? 0, cap = Math.max(1, r.budget?.cap ?? 1);
  const pct = Math.min(100, Math.round(used / cap * 100));
  $('ovBudgetBadge').textContent = r.budget?.degraded ? '已降级' : pct + '%';
  $('ovBudgetBadge').className = 'badge ' + (r.budget?.degraded ? 'bad' : 'ok');
  $('ovBudgetText').textContent = '今日有效消耗 ' + used + ' / ' + cap + '（缓存 token 扣除：' + (r.budget?.countCachedTokens ? '否' : '是') + '，调用 ' + (r.budget?.calls ?? 0) + ' 次）';
  $('ovBudgetBar').style.width = pct + '%';
  $('ovUpstream').textContent = '接口：' + (r.guard?.upstream?.baseURL || '(未配置)');

  $('ovStopBadge').textContent = stopped ? '已急停' : '正常放行';
  $('ovStopBadge').className = 'badge ' + (stopped ? 'bad' : 'ok');
  $('ovStopText').textContent = stopped ? ('哨兵文件已触发：' + (r.stop?.path || 'data/STOP')) : ('未触发急停（哨兵路径：' + (r.stop?.path || 'data/STOP') + '）');
}
function card(title, val, sub) {
  return '<div class="card"><div class="muted">' + esc(title) + '</div><div class="stat">' + esc(val) + '</div><div class="muted" style="margin-top:4px">' + esc(sub) + '</div></div>';
}

async function testLlm() {
  $('llmProbeOut').textContent = '正在探测上游 LLM 连通性...';
  try {
    const r = await api('/api/guard/test', { method: 'POST' });
    $('llmProbeOut').textContent = JSON.stringify(r, null, 2);
    toast(r.ok ? 'LLM 连通正常 (' + r.latencyMs + 'ms)' : ('未连通：' + r.error), !r.ok);
  } catch (e) { toast(e.message, true); }
}

async function triggerStop() {
  if (!confirm('确认立即触发急停 STOP？触发后需人工删除 data/STOP 文件才能恢复。')) return;
  try {
    await api('/api/guard/stop', { method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify({ reason: 'console_button' }) });
    toast('已触发急停 STOP');
    loadAll();
  } catch (e) { toast(e.message, true); }
}

async function loadMemories() {
  const q = encodeURIComponent($('memQ').value.trim());
  const st = encodeURIComponent($('memStatus').value);
  const vis = encodeURIComponent($('memVis').value);
  const r = await api('/api/memories?q=' + q + '&status=' + st + '&visibility=' + vis + '&limit=80');
  $('memRows').innerHTML = (r.items || []).map((m) =>
    '<tr><td>' + esc(m.content) + '</td><td><span class="badge">' + esc(m.kind) + '</span></td>' +
    '<td><span class="badge ' + (m.visibility === 'private' ? 'warn' : 'info') + '">' + esc(m.visibility) + '</span></td>' +
    '<td class="muted">' + esc(m.ownerId) + '</td>' +
    '<td>' + (m.status === 'active' ? '<button class="btn sm danger" onclick="forgetMem(\\'' + esc(m.id) + '\\')">遗忘</button>' : '<span class="muted">已遗忘</span>') + '</td></tr>'
  ).join('') || '<tr><td colspan="5" class="muted">暂无匹配记忆</td></tr>';
}
async function addMemory() {
  const content = $('memNewText').value.trim();
  if (!content) return toast('请输入内容', true);
  await api('/api/remember', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ content, visibility:$('memNewVis').value, kind:$('memNewKind').value }) });
  $('memNewText').value = '';
  toast('已保存记忆');
  loadMemories(); loadAll();
}
async function forgetMem(id) {
  await api('/api/forget', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ id, reason:'console' }) });
  toast('已软遗忘');
  loadMemories(); loadAll();
}

async function loadCore() {
  const r = await api('/api/core');
  $('coreGrid').innerHTML = (r.blocks || []).map((b) =>
    '<div class="card"><h3>' + esc(b.title) + ' <span class="badge ' + (b.pinned ? 'warn' : 'info') + '">' + esc(b.id) + ' · v' + b.version + (b.pinned ? ' · 锁定' : '') + '</span></h3>' +
    '<textarea id="cb-' + esc(b.id) + '" rows="4" ' + (b.pinned ? 'disabled' : '') + '>' + esc(b.content) + '</textarea>' +
    '<div class="row" style="margin-top:8px;justify-content:space-between">' +
    (b.pinned ? '<span class="muted">底线块默认锁定，防止 Agent 自行改写。</span>' :
      '<input id="cr-' + esc(b.id) + '" placeholder="修改原因（必填）" style="flex:1" />' +
      '<button class="btn sm" onclick="revertCore(\\'' + esc(b.id) + '\\', ' + Math.max(1, b.version - 1) + ')">回滚上一版</button>' +
      '<button class="btn sm primary" onclick="saveCore(\\'' + esc(b.id) + '\\')">保存</button>') +
    '</div></div>'
  ).join('');
}
async function saveCore(id) {
  const content = $('cb-' + id).value.trim();
  const reason = $('cr-' + id).value.trim();
  if (!reason) return toast('请填写修改原因', true);
  try {
    await api('/api/core/' + encodeURIComponent(id), { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ content, reason }) });
    toast('已更新 ' + id);
    loadCore();
  } catch (e) { toast(e.message, true); }
}
async function revertCore(id, version) {
  try {
    await api('/api/core/' + encodeURIComponent(id) + '/revert', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ version }) });
    toast('已回滚 ' + id + ' 到 v' + version);
    loadCore();
  } catch (e) { toast(e.message, true); }
}

async function loadState() {
  const [st, loops] = await Promise.all([api('/api/status'), api('/api/open_loops?status=open')]);
  const cur = st.stateRaw?.current || {};
  $('stateHintLine').textContent = st.state?.text || '(暂无状态提示)';
  const dims = [['energy','精力'],['valence','情绪效价'],['arousal','唤醒度'],['social','社交渴求'],['curiosity','好奇心'],['tension','紧张度']];
  $('stateBars').innerHTML = dims.map(([k, label]) => {
    const raw = Number(cur[k] ?? 0);
    const pct = k === 'valence' ? Math.round((raw + 1) * 50) : Math.round(Math.max(0, Math.min(1, raw)) * 100);
    return '<div style="margin-bottom:8px"><div class="row" style="justify-content:space-between"><span>' + label + '</span><span class="muted">' + raw.toFixed(2) + '</span></div><div class="bar"><i style="width:' + pct + '%"></i></div></div>';
  }).join('');
  $('mindBox').textContent = st.mind?.text || '(暂无 working_mind，可由后台总结任务写入)';
  $('loopRows').innerHTML = (loops.items || []).map((l) =>
    '<tr><td>' + esc(l.title) + '</td><td><span class="badge">' + esc(l.kind) + '</span></td><td><span class="badge ok">' + esc(l.status) + '</span></td>' +
    '<td><button class="btn sm" onclick="closeLoop(\\'' + esc(l.id) + '\\')">完成/关闭</button></td></tr>'
  ).join('') || '<tr><td colspan="4" class="muted">暂无未完结事项</td></tr>';
}
async function addLoop() {
  const title = $('loopTitle').value.trim();
  if (!title) return toast('请输入标题', true);
  await api('/api/open_loops', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ title, kind:'followup' }) });
  $('loopTitle').value = '';
  toast('已添加事项'); loadState(); loadAll();
}
async function closeLoop(id) {
  await api('/api/open_loops/' + encodeURIComponent(id) + '/close', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ reason:'done' }) });
  toast('已关闭'); loadState(); loadAll();
}

async function loadP2() {
  const s = await api('/api/p2/stats');
  const map = Object.fromEntries((s.byStatus || []).map((x) => [x.status, x.c]));
  $('p2Cards').innerHTML =
    card('总语料条数', s.totalItems ?? 0, s.exists ? 'learning_corpus.db' : '尚未初始化') +
    card('accepted_style', map.accepted_style ?? 0, '可用于闲聊接话参考') +
    card('knowledge_only', map.knowledge_only ?? 0, '梗百科/外部知识（非经历）') +
    card('rejected', map.rejected ?? 0, '广告/水贴/红线已拦截');
}
async function testP2() {
  const q = $('p2TestQ').value.trim();
  const mode = $('p2TestMode').value;
  if (!q) return;
  const r = await api('/api/p2?q=' + encodeURIComponent(q) + '&mode=' + encodeURIComponent(mode));
  $('p2TestOut').textContent = JSON.stringify({ skipped: r.skipped, styleCount: r.styleCount, memeCount: r.memeCount, ms: r.ms, text: r.text }, null, 2);
}
async function importP2() {
  const jsonl = $('p2ImportText').value.trim();
  if (!jsonl) return toast('请粘贴 JSONL 内容', true);
  try {
    const r = await api('/api/p2/import', {
      method:'POST', headers:{'content-type':'application/json'},
      body:JSON.stringify({ sourceId:$('p2SrcId').value.trim() || 'user-import', allowStyle:$('p2AllowStyle').checked, jsonl }),
    });
    $('p2ImportOut').classList.remove('hidden');
    $('p2ImportOut').textContent = JSON.stringify(r, null, 2);
    toast('导入完成：新增 ' + (r.inserted ?? 0) + ' 条');
    loadP2();
  } catch (e) { toast(e.message, true); }
}

async function loadIntegrations() {
  const r = await api('/api/integrations');
  $('intGrid').innerHTML = (r.items || []).map((it) =>
    '<div class="card"><h3>' + esc(it.name) + (it.recommended ? ' <span class="badge ok">优先推荐</span>' : '') + '</h3>' +
    '<div class="muted">' + esc(it.mode) + '</div>' +
    (it.configPath ? '<div class="muted" style="margin-top:4px">配置位置：<code>' + esc(it.configPath) + '</code></div>' : '') +
    '<pre class="code">' + esc(it.snippet) + '</pre>' +
    '<div class="row" style="margin-top:8px;justify-content:space-between">' +
    '<span class="muted" style="flex:1">' + esc(it.note) + '</span>' +
    '<button class="btn sm primary" onclick="copyText(' + JSON.stringify(it.snippet).replace(/"/g, '&quot;') + ')">复制配置</button>' +
    '</div></div>'
  ).join('');
}
function copyText(txt) {
  navigator.clipboard.writeText(txt).then(() => toast('已复制到剪贴板')).catch(() => toast('复制失败，请手动选中', true));
}

async function loadBackups() {
  const r = await api('/api/backups');
  $('bakRows').innerHTML = (r.items || []).map((b) =>
    '<tr><td><code>' + esc(b.name) + '</code></td><td class="muted">' + esc(b.createdAt || '-') + '</td><td class="muted">' + esc((b.files || []).map((f) => f.name).join(', ')) + '</td></tr>'
  ).join('') || '<tr><td colspan="3" class="muted">暂无备份快照</td></tr>';
}
async function runBackupNow() {
  try {
    const r = await api('/api/backups', { method:'POST' });
    toast('备份并校验通过：' + r.files + ' 个文件');
    loadBackups();
  } catch (e) { toast(e.message, true); }
}

async function sendSandbox() {
  const text = $('sbInput').value.trim();
  if (!text) return;
  $('sbInput').value = '';
  appendSb('user', text);
  const r = await api('/api/chat', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ text, isGroup:$('sbGroup').checked }) });
  appendSb('bot', r.reply + ' [' + r.mode + ' · ' + r.latencyMs + 'ms]');
  $('sbCtx').textContent = JSON.stringify({ context: r.context, memHits: (r.details?.memHits || []).map((h) => ({ id: h.id, vis: h.visibility, content: h.content })), p2: r.details?.p2Text || '' }, null, 2);
  loadAll();
}
function appendSb(role, text) {
  const d = document.createElement('div');
  d.className = 'bubble ' + role; d.textContent = text;
  $('sbLog').appendChild(d); $('sbLog').scrollTop = $('sbLog').scrollHeight;
}

loadAll();
setInterval(loadAll, 20000);
</script>
</body>
</html>`
}
