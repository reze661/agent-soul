'use strict';

// Generate a standalone reader from the public, synthetic replay only.
const fs = require('node:fs');

const cases = new Map([
  ['skip',     ['skipped', '没有发出查询', '先放一放']],
  ['headline', ['headline', '只读到标题']],
  ['empty',    ['empty', '没有匹配的材料', '返回的列表是空的']],
  ['broken',   ['missing', '正文未能打开']],
  ['error',    ['error', '服务出错', '查询中断了']],
  ['read',     ['read', '读到一篇正文']],
  ['conflict', ['read', '读到两篇正文']]
]);

function escapeHTML(s) {
  if (typeof s !== 'string' || !s.trim()) throw new Error('公开回放缺少文字');
  return s.replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
}

function validate(report) {
  if (report?.synthetic !== true || report.mode !== 'loopback-replay' ||
      !Array.isArray(report.scenarios) || report.scenarios.length !== cases.size) {
    throw new Error('需要七组本机合成回放');
  }
  const seen = new Set();
  for (const row of report.scenarios) {
    const c = cases.get(row.id);
    if (!c || c[0] !== row.status || seen.has(row.id) ||
        !Number.isSafeInteger(row.requests) || row.requests < 0 ||
        !Array.isArray(row.sources) || row.sources.length !== (row.id === 'conflict' ? 2 : c[2] ? 0 : 1)) {
      throw new Error('回放情形和结果不一致');
    }
    seen.add(row.id);
    if (row.id === 'skip' ? (row.query != null || row.requests !== 0) : !row.query || !row.requests) {
      throw new Error('回放的查询记录不一致');
    }
    for (const x of row.sources) {
      const read = row.status === 'read';
      if (x.depth !== (read ? 'read' : 'headline') ||
          x.status !== row.status || (read ? !x.text : x.text != null) ||
          x.quote !== (read ? x.text : x.title)) {
        throw new Error('引用与实际读到的材料不一致');
      }
    }
  }
}

// The same window-side diary illustration used by the notebook and 170–172.
const cover = fs.readFileSync(require('node:path').join(__dirname,'../packages/companion-ui/chibi.png')).toString('base64');
const css = `
*{box-sizing:border-box}
:root{color-scheme:light;--ink:#302e46;--muted:#6a6379;--violet:#634c8e;--paper:#fffefc;--rule:#e9e3de}
body{margin:0;background:#f8f7f4;color:var(--ink);font:16px/1.75 "Microsoft YaHei UI","PingFang SC","Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
main{width:min(1080px,92%);margin:0 auto}
header,.brand,.eyebrow,.line,.search,footer,.section-name,summary,.paperline{display:flex;align-items:center}
header,footer,.line,.section-name,summary,.paperline{justify-content:space-between;gap:12px}
header,footer{padding:20px 2px;font-size:14px;color:var(--muted)}
.brand{font-size:17px;color:var(--violet);gap:10px;letter-spacing:.3px}
.brand svg,.search svg,.paperline svg{flex:none}
p,h1,h2,h3,h4,blockquote,dl,dd{margin:0}
.cover{position:relative;isolation:isolate;overflow:hidden;border-radius:24px;background:#ffeddd url(data:image/png;base64,${cover}) 66% 45%/cover no-repeat;min-height:254px;padding:38px 5%;display:grid;align-content:center}
.cover::before{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(90deg,#fff1dcfa,#fff0deea 27%,#fff1dfae 43%,transparent 66%)}
.eyebrow{gap:15px;color:#825439;font-size:13px;letter-spacing:2px}
.eyebrow i{display:inline-block;width:1px;height:12px;transform:rotate(23deg);background:#b79072}
h1{font-size:clamp(30px,3.3vw,46px);margin:10px 0;line-height:1.4;color:#422f3e}
.cover p{color:#604344;font-size:16px}
.layout{display:grid;grid-template-columns:214px minmax(0,1fr);gap:24px;margin-top:24px;align-items:start}
aside h2{margin:8px 0 11px 13px;font-size:14px;letter-spacing:1.2px;color:#665e75;font-weight:500}
nav{display:grid;gap:4px}
button,summary{cursor:pointer;-webkit-tap-highlight-color:transparent}
button{background:none;border:none;color:#534b69;border-radius:11px;display:flex;align-items:center;text-align:left;padding:11px 11px 11px 14px;min-height:46px;font:inherit;font-size:15px}
button:hover{background:#f0ecf4}
button[aria-pressed=true]{color:#594087;background:#eae4f6;font-weight:600}
button:focus-visible,summary:focus-visible{outline:3px solid #8362ae;outline-offset:3px}
button b,.number{font:14px Georgia,serif;font-variant-numeric:tabular-nums;margin-right:14px;color:#75618e}
button[aria-pressed=true] b{color:#5e4690}
aside p{font-size:13px;color:var(--muted);padding:18px 10px 0 13px;line-height:1.9}
section{background:var(--paper);border:1px solid var(--rule);border-radius:22px;padding:26px 32px 22px;box-shadow:0 6px 26px #43332105;min-width:0}
.line{flex-wrap:wrap;gap:7px;color:var(--violet);font-size:14px}
.number{margin-right:9px}
.line em{font-style:normal;font-size:13px;color:#276859;background:#e9f4ef;padding:3px 11px;border-radius:16px}
.empty .line em,.skip .line em{background:#f0edf4;color:#675d78}
.broken .line em,.error .line em{background:#fdf0e3;color:#935036}
section h2{font-size:clamp(21px,2vw,25px);line-height:1.52;margin:14px 0 7px;text-wrap:balance}
.search{gap:8px 10px;flex-wrap:wrap;color:var(--muted);font-size:14px}
.search span{color:#594d70;white-space:pre-wrap;word-spacing:.28em;font-weight:500}
.papers{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,291px),1fr));gap:14px;margin:19px 0 0}
.paper{position:relative;border-radius:15px;padding:17px 19px 18px;background:#f4f1f9;--tone:#634c88;min-width:0}
.paper:nth-child(even){background:#edf5f2;--tone:#32675e}
.paperline{color:var(--tone);font-size:13px;letter-spacing:.4px;justify-content:flex-start;gap:7px}
.paper h3{color:var(--tone);font-size:16px;line-height:1.65;margin:6px 0 0;text-wrap:balance}
.paper h3 span{display:inline-block;max-width:100%}
.paper blockquote{font-size:15px;line-height:1.86;margin-top:9px;white-space:pre-wrap}
.absent{font-size:14px;color:var(--muted);margin-top:7px}
.note{margin:17px 0;font-size:15px;line-height:1.85}
.nohit{margin:20px 0 18px;border-radius:14px;background:#f4f2f7;padding:18px 20px}
.error .nohit{background:#fcf2e9}
.nohit h3{font-size:17px}
.nohit .note{margin:5px 0 0}
details{border-top:1px solid var(--rule);font-size:14px;color:var(--muted);padding-top:12px}
summary{list-style:none;color:var(--violet);padding:3px 0;min-height:32px}
summary::-webkit-details-marker{display:none}
summary span:first-child:before{content:"";display:inline-block;width:7px;height:7px;border-right:1.6px solid;border-bottom:1.6px solid;transform:rotate(-45deg);margin:0 10px 1px 1px}
details[open] summary span:first-child:before{transform:rotate(45deg);margin-bottom:3px}
summary span+span{font-size:13px;color:var(--muted);white-space:nowrap}
.summary-time{margin-top:12px;font-size:13px}
.evidence{border-left:2px solid #e0d4eb;margin:14px 0 6px;padding:0 0 0 16px}
.evidence h4{font-size:14px;color:#55476f;line-height:1.65}
.evidence blockquote{color:var(--ink);margin:7px 0 10px;white-space:pre-wrap}
mark{padding:1px 0;background:#ffedbd;color:inherit;border-radius:2px}
dl{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:4px 13px;font-size:13px}
dd{color:#514c63;font:13px/1.75 Consolas,"Courier New",monospace}
.fine{background:#f2ede4;color:#674c3b;border-radius:15px;padding:18px 23px;margin-top:20px;line-height:1.9;font-size:14px}
.fine strong{margin-right:1em;color:#694333}
.trial{margin:24px 0 0;background:var(--paper);border-radius:21px;border:1px solid var(--rule);padding:clamp(16px,3vw,32px)}
.trial h2{font-size:clamp(21px,2.2vw,27px);margin:5px 0 9px}
.trial .turn{margin:20px 0 12px;border-left:3px solid #e6b35c;padding-left:16px}
.trial .turn h3{color:#87522e;font-size:14px;font-weight:600}
.trial .turn p{margin-top:4px;font-weight:600}
.trial .aside{color:var(--muted);font-size:14px;line-height:1.8}
.trial details{margin-top:16px}
.trial .paper p{margin-top:8px;font-size:14px}
.trial .paper blockquote{margin-top:5px}
.trial .evidence blockquote{white-space:normal}
.trail{color:var(--violet);font-size:14px;display:inline-block;margin:9px 0 0 13px;text-underline-offset:4px}
footer{font-size:13px;flex-wrap:wrap;gap:4px 12px;padding-bottom:26px}
@media (max-width:950px){
  .cover{min-height:216px;padding:28px 4.5%}
  .cover p{font-size:15px}
  .layout{grid-template-columns:193px minmax(0,1fr);gap:16px}
  section{padding:22px}
  button{font-size:14px}
  .paper{padding:16px}
}
@media (max-width:760px){
  main{width:93%}
  header,footer{padding:15px 1px;font-size:13px}
  .layout{grid-template-columns:minmax(0,1fr);gap:15px;margin-top:15px}
  aside h2{font-size:13px;margin:0 0 8px}
  aside p{display:none}
  .trail{margin:9px 0 0 2px;font-size:13px}
  nav{grid-template-columns:repeat(2,minmax(0,1fr));gap:5px}
  button{padding:8px 5px;border:1px solid #e6e0ed;justify-content:center;min-height:43px;line-height:1.5;text-align:center}
  button[aria-pressed=true]{border-color:#e5dbf4}
  button:last-child:nth-child(odd){grid-column:1/-1}
  button b{display:none}
  section{padding:20px 19px;border-radius:18px}
  .fine{margin-top:15px;padding:15px 17px;font-size:13px}
  .fine strong{display:block}
  .brand{font-size:16px;gap:7px}
}
@media (max-width:660px){
  .cover{padding:clamp(160px,46vw,270px) 18px 18px;background-size:auto 81%;background-position:76% 0;border-radius:18px}
  .cover::before{background:linear-gradient(0deg,#ffefdc 0%,#ffefdc 30%,#ffefdcd4 42%,transparent 60%)}
  .eyebrow{font-size:12px;gap:12px;letter-spacing:1.2px}
  h1{font-size:clamp(24px,6.5vw,34px);margin:3px 0}
  .cover p,.eyebrow{font-size:13px}
  .line{font-size:13px}
  .line em{font-size:12px;padding:3px 9px}
  section h2{font-size:20px;margin:11px 0 8px}
  .papers{margin-top:15px;gap:10px}
  .paper{padding:14px 15px}
  .paper h3{font-size:15px}
  .paper blockquote,.note{font-size:14px;line-height:1.85}
  .note{margin:13px 0}
  .search{gap:6px;font-size:13px}
  .nohit{margin:16px 0;padding:14px}
  .evidence{padding-left:10px}
  dl{display:block}
  dd{margin-bottom:6px}
  summary{font-size:13px;gap:5px;flex-wrap:wrap}
  summary span+span{font-size:12px}
  footer{font-size:12px}
}
@media (max-width:355px){
  header{font-size:12px}
  .brand{font-size:15px}
  .cover p{font-size:13px}
  .cover{padding-bottom:16px}
  section{padding:16px 13px}
  .paper{padding:13px}
  .line{font-size:12px}
  .number{font-size:12px;margin-right:6px}
  .line em{padding:2px 7px}
  .search svg{display:none}
  button{font-size:13px}
  summary span+span{font-size:11px}
}
@media print{
  body{background:white}
  aside,footer{display:none}
  .cover{min-height:auto;padding:0 0 14px}
  .layout,section[hidden]{display:block!important}
  section{box-shadow:none;break-inside:avoid;margin-bottom:16px}
}
`;

const icon = (path, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const star = icon('<path fill="#ffdf9d" d="M12 1Q13 11 23 12Q13 13 12 23Q11 13 1 12Q11 11 12 1Z"/>', 17);
const lens = icon('<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>');
const page = icon('<path d="M6 2h9l4 4v15H5V2Z M14 2v5h5M9 11h6M9 15h4"/>');
const number = i => String(i+1).padStart(2,'0');

function instant(ms) {
  if (!Number.isSafeInteger(ms)) throw new Error('缺少模拟时间');
  return new Date(ms).toISOString().replace('T', ' ').replace('Z', ' UTC');
}

function source(item, i) {
  const full = item.depth === 'read';
  const unavailable = item.status === 'missing';
  const caption = full ? '正文' : '标题';
  const title = escapeHTML(item.title).split(' · ').map(x => `<span>${x}</span>`).join(' · ');
  return `<article class="paper">
    <div class="paperline">${page}记录 ${number(i)}　·　${caption}</div>
    <h3>${title}</h3>
    ${full ? `<blockquote>${escapeHTML(item.text)}</blockquote>` :
      `<p class="absent">${unavailable ? '原链接已失效，只剩下检索页上的篇名。' : '查阅到篇名为止，正文没有打开。'}</p>`}
  </article>`;
}

function evidence(item, i) {
  if (!/^https:\/\/example\.test\/article\/[a-z0-9_-]+$/i.test(item.url)) throw new Error('仅展示合成来源地址');
  const full = item.depth === 'read';
  return `<div class="evidence">
    <h4>记录 ${number(i)}　·　${full ? '引自正文' : '仅引自标题'}</h4>
    <blockquote><mark>${escapeHTML(item.quote)}</mark></blockquote>
    <dl>
      <dt>虚构来源</dt><dd>${escapeHTML(item.url)}</dd>
      <dt>模拟时间</dt><dd>${instant(item.at)}</dd>
      <dt>哈希值</dt><dd>${escapeHTML(item.hash)}</dd>
    </dl>
  </div>`;
}

function panel(row, i) {
  const [,result,emptyLabel] = cases.get(row.id);
  const records = row.sources;
  const note = `<p class="note">${escapeHTML(row.note)}</p>`;
  return `<section class="${row.id}" id="v${i}" aria-labelledby="b${i}"${row.id === 'conflict' ? '' : ' hidden'}>
    <div class="line"><span><span class="number">${number(i)}</span>${escapeHTML(row.label)}</span><em>${result}</em></div>
    <h2>${escapeHTML(row.question)}</h2>
    <div class="search">${lens}${row.query ? `检索词<span>${escapeHTML(row.query)}</span>` : '没有提交检索词'}</div>
    ${records.length ? `<div class="papers">${records.map(source).join('')}</div>${note}` :
        `<div class="nohit"><h3>${emptyLabel}</h3>${note}</div>`}
    <details>
      <summary><span>${records.length ? '核对引文和来源' : '查看查阅记录'}</span><span>本机请求 ${row.requests} 次</span></summary>
      <p class="summary-time">查阅时间（模拟）　${instant(row.at)}</p>
      ${records.length ? records.map(evidence).join('') : '<p>这次没有可引用的材料。</p>'}
    </details>
  </section>`;
}

function comparison(trials) {
  const [dock, paper] = trials;
  if (dock.status !== 'skipped' || dock.requests !== 0 || paper.review?.decision !== 'rewrite' ||
      paper.sources.map(x=>x.depth).join('/') !== 'read/read/headline') throw Error('渡口记录不完整');
  const lines=paper.review.citations.filter(c=>c.n>4).map(c=>{
    const item=paper.sources[c.n-5];
    if(!item?.text?.includes(c.quote)) throw Error('找不到新引文');
    return `<div class="evidence"><h4>${escapeHTML(item.title)}</h4><blockquote><mark>${escapeHTML(c.quote)}</mark></blockquote></div>`;
  }).join('');
  return `<article id="ferry" class="trial">
    <div class="eyebrow">回到渡口<i></i>两次独立选择</div>
    <h2>木椅响了，窗边的纸条也卷了起来</h2>
    <p class="aside">还记得 172 里的候船厅吗？这回，两个独立的模型会话各自接到了当时留下的一个问题。它们可以查资料，也可以让问题先留着。</p>
    <div class="papers">
      <div class="paper"><div class="paperline">木椅那一组　·　没查</div>
      <blockquote>${escapeHTML(dock.question)}</blockquote><p>这次只返回了“不查”，没有说明原因。我们也没有替它补一个。</p></div>
      <div class="paper"><div class="paperline">纸条那一组　·　读了两篇</div>
      <blockquote>${escapeHTML(paper.question)}</blockquote><p>检索词　${escapeHTML(paper.decision.query)}</p></div>
    </div>
    <p class="note">本机资料库找出三个标题。纸条那组选了两篇，留下了两处值得再想想的原话。</p>
    ${lines}
    <div class="turn"><h3>复核后，问题变了</h3><p>${escapeHTML(paper.review.question)}</p></div>
    <p class="aside">断在胶点上，和纸本身变脆，是两回事。这次改写把断在哪里也列进了观察。它仍然是个问题。</p>
    <details><summary><span>展开这次返回的三个标题和两段正文</span><span>模拟检索</span></summary>
    ${paper.sources.map(evidence).join('')}</details>
  </article>`;
}

function render(report) {
  validate(report);
  const rows = report.scenarios;
  const buttons = rows.map((row, i) =>
    `<button id="b${i}" type="button" aria-pressed="${row.id === 'conflict'}" aria-controls="v${i}"><b aria-hidden="true">${number(i)}</b>${escapeHTML(row.label)}</button>`).join('\n');
  return `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; connect-src 'none'">
<title>小鱼去查了什么 · 174</title>
<style>${css}</style>
<noscript><style>aside{display:none}.layout,section[hidden]{display:block!important}section{margin-bottom:16px}</style></noscript>
</head><body><main>
<header><strong class="brand">${star}Agent Soul</strong><span>生活手记　·　174</span></header>
<div class="cover">
  <div class="intro">
    <div class="eyebrow">小鱼的方向<i></i>离线实验</div>
    <h1>小鱼去查了什么？</h1>
    <p>五月八日，栖灯院的雨停了。<br>哪边的石阶先干？两份手记各有说法。</p>
  </div>
</div>
<div class="layout">
  <aside>
    <h2 id="selection">换一种情形</h2>
    <nav aria-labelledby="selection">${buttons}</nav>
    <p>七次回放，同一个问题。<br>看看每次能读到哪一步。</p>
    <a class="trail" href="#ferry">回到渡口，看看那几张纸条 ↓</a>
  </aside>
  <div aria-live="polite" aria-atomic="true">${rows.map(panel).join('\n')}</div>
</div>
${comparison(report.trials)}
<p class="fine"><strong>这些记录从哪里来？</strong>所有材料均为虚构。石阶的七种情形按预设步骤回放。渡口的选择来自两次独立模型会话，程序重放首次回答，并单独把纸条的正文交给复核环节。实验只向本机发出 HTTP 请求，日常的小鱼还未接入。</p>
<footer><span>小鱼的方向　·　合成材料</span><span>离线阅读　/　本页不发出请求</span></footer>
</main>
<script>
const buttons = [...document.querySelectorAll('nav button')];
const panels = [...document.querySelectorAll('section')];
buttons.forEach((button, index) => button.addEventListener('click', () => {
  buttons.forEach((item, i) => item.setAttribute('aria-pressed', String(i === index)));
  panels.forEach((item, i) => { item.hidden = i !== index; });
}));
</script>
</body></html>\n`;
}

module.exports = {render};
if (require.main === module) {
  if (process.argv.length !== 4) throw new Error('Usage: node autonomy_search_reader.cjs <report.json> <output.html>');
  const report = JSON.parse(fs.readFileSync(process.argv[2], 'utf8').replace(/^\uFEFF/, ''));
  fs.writeFileSync(process.argv[3], render(report), {encoding:'utf8',flag:'wx'});
}
