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

// Original inline artwork. All paint references resolve inside the SVG.
const pond = `<svg aria-hidden="true" class="pond" viewBox="0 0 640 260" preserveAspectRatio="xMaxYMid slice">
<defs>
  <linearGradient id="sky" x1=".12" y1=".37" x2=".92" y2=".8">
    <stop stop-color="#f9e6d9"/><stop offset=".45" stop-color="#f4deda"/><stop offset="1" stop-color="#c6cce8"/>
  </linearGradient>
  <linearGradient id="water" x2=".48" y2="1">
    <stop stop-color="#ffebc6"/><stop offset=".38" stop-color="#e5dce4"/><stop offset="1" stop-color="#aabbd7"/>
  </linearGradient>
  <linearGradient id="fin" x2=".82" y2=".85">
    <stop stop-color="#a1d8ee"/><stop offset=".42" stop-color="#76a6d8"/><stop offset="1" stop-color="#475795"/>
  </linearGradient>
  <linearGradient id="whale" x1=".42" y1=".06" x2=".55" y2=".96">
    <stop stop-color="#8cc6e7"/><stop offset=".38" stop-color="#608ccb"/><stop offset=".84" stop-color="#495b9f"/><stop offset="1" stop-color="#849bd0"/>
  </linearGradient>
  <linearGradient id="sun" x2=".7" y2="1"><stop stop-color="#fffbdf"/><stop offset="1" stop-color="#ffe1b1"/></linearGradient>
  <radialGradient id="halo"><stop stop-color="#fff9e3"/><stop offset="1" stop-color="#ffedce" stop-opacity="0"/></radialGradient>
  <path id="glint" d="M0-10Q1-1 8 0Q1 1 0 10Q-1 1-8 0Q-1-1 0-10Z"/>
  <path id="leaf" d="M0 0Q5-24 37-19Q26 3 0 0Z"/>
</defs>
<path fill="url(#sky)" d="M0 0h640v260H0z"/>
<ellipse cx="290" cy="90" rx="219" ry="170" fill="url(#halo)"/>
<circle cx="278" cy="95" r="66" fill="url(#sun)"/>
<g fill="#fff8ec" opacity=".73">
  <path d="M147 71q15-3 38-3c23 0 25-9 50-5l35 2q-3 5-29 4l-35 1q-36 6-59 1Z"/>
  <path d="M314 46q36-1 46-5 18-5 29 0l25 2-48 3q-44 3-52 0Z"/>
</g>
<path d="M0 167q93-35 151-25t105 0c65-22 91-9 145-19 88-17 101-42 239-25v162H0Z" fill="#e1d5e1"/>
<path d="M0 144c123 21 173-5 251-2s144-20 223-22c56-2 116 0 166-14v154H0Z" fill="url(#water)"/>
<g fill="none" stroke-linecap="round">
  <path d="M174 155h89m-49 7h77m-83 10h56m-83 12h90m-59 21h115m-177 8h100m39-44h44m-92 49h46m-43 11h73" stroke="#fff2d9" stroke-width="3"/>
  <path d="M459 211q84 10 181-14m-166 23q81 9 152-9m-80-72q47-3 80-14M36 235q58-26 157-13m-7 16q80 8 139 0" stroke="#9096bf" opacity=".66"/>
  <path d="M433 226q79 22 198-4m-281 9q-40 5-77 1m229-108 138-9m-125 14 51-2M121 187h66" stroke="#fff" stroke-width="1.6" opacity=".72"/>
</g>
<g transform="translate(151 76)">
  <ellipse cx="78" cy="98" rx="79" ry="7" fill="#b58498" opacity=".17"/>
  <g stroke="#fffdf2" stroke-width="1.6" fill="none">
    <path d="M21 95Q-8 97 6 101Q25 107 83 106m37-2q75-7 14-12M16 110q46 8 121 0"/>
  </g>
  <path d="M9 61 68 79l68-27-29 42H47Z" fill="#f3bb8c"/>
  <path d="m55 76 26-57 24 48Z" fill="#fffaf0"/>
  <path d="m81 19 4 47-30 10Z" fill="#ffdeac"/>
  <path d="m9 61 45 20 20 12-27 1Z" fill="#ffefce"/>
  <path d="m136 52-29 42-60 0Z" fill="#fffaf2"/>
  <path d="m47 94 89-42-57 33Z" fill="#efd5ba"/>
</g>
<g fill="none" stroke="#fff6e9" stroke-linecap="round">
  <path d="M326 197c-30 7-8 16 48 13m45-1q59-6 31-11m-29 18c-61 10-134-1-121-15m28 22q35 6 61 4" stroke-width="1.6"/>
  <path d="M466 174c-15 4-3 8 33 8s61-11 29-11m-48 17q39 5 74-11" stroke-width="1.4"/>
</g>
<g transform="translate(0 1)">
  <path d="M487 119c26-2 37-19 44-42-41-4-49-29-54-48 21 4 46-1 62 28 12-26 42-19 62-28-8 35-29 51-56 51-7 34-28 56-58 65Z" fill="url(#fin)"/>
  <path d="M481 33q30 39 52 36m14-1q30-6 50-34" fill="none" stroke="#b9d4ed" stroke-width="2" opacity=".75"/>
  <path d="M436 112q17-28 43-22-11 9-9 27Z" fill="#7199d0"/>
  <path d="M303 143c0-38 36-67 83-67 63 0 89 61 137 28-16 49-72 85-140 85-45 0-80-17-80-46Z" fill="url(#whale)"/>
  <path d="M304 151q22 14 47-1c48-24 94 29 167-39-30 64-95 80-145 78-38-2-64-16-69-38Z" fill="#fff3de"/>
  <g stroke="#e9c7be" stroke-width="1.5" fill="none" stroke-linecap="round">
    <path d="M323 159q5 11 23 21m-8-23q5 18 26 28m-11-32q7 23 27 33m-10-36q8 25 27 34"/>
  </g>
  <path d="M304 151q16 9 34 4" fill="none" stroke="#364174" stroke-width="2.6" stroke-linecap="round"/>
  <path d="M400 141c17-1 29 20 56 23-6 17-46 17-61-14Z" fill="url(#fin)"/>
  <path d="M402 143q20 20 48 22" stroke="#aecdea" stroke-width="2" fill="none" opacity=".64"/>
  <path d="M326 104q14-16 42-20" stroke="#bde6f5" stroke-width="4" stroke-linecap="round" fill="none"/>
  <circle cx="351" cy="127" r="9.3" fill="#314170"/><circle cx="348" cy="123.5" r="3" fill="white"/>
  <circle cx="354" cy="131" r="1.5" fill="#95cdff"/>
  <ellipse cx="364" cy="141" rx="10" ry="4.6" fill="#ffb4af" opacity=".93"/>
  <g fill="#c3dcf1"><ellipse cx="416" cy="102" rx="6" ry="4" transform="rotate(20 416 102)"/><circle cx="430" cy="111" r="3"/><circle cx="444" cy="115" r="2"/><circle cx="405" cy="108" r="2.4"/></g>
  <path d="M366 74c-5-16-23-32-34-21-8 9 6 14 9 8 7-1 17 7 25 13Zm5-2c1-10 12-30 25-29 12 0 9 15-1 13-7-3-16 6-24 16Zm-3-8c-8-15-6-27-2-28 8-2 5 11 2 28Z" fill="#77a7d5"/>
</g>
<g fill="none" stroke="#fff9ee" stroke-width="1.8">
  <circle cx="300" cy="135" r="4"/><circle cx="310" cy="110" r="7"/><circle cx="287" cy="96" r="3"/>
  <circle cx="488" cy="54" r="4.6"/><circle cx="499" cy="44" r="2.2"/>
</g>
<g fill="#fff9e2"><use href="#glint" x="437" y="58"/><use href="#glint" x="566" y="154"/><use href="#glint" x="149" y="133"/></g>
<g fill="#f3ac67"><use href="#glint" transform="translate(173 85) scale(.64)"/><use href="#glint" transform="translate(334 69) scale(.75)"/></g>
<g fill="#6b749d" opacity=".87">
  <path d="M533 260q41-48 107-54v54Z" fill="#777ca6"/>
  <path d="M573 260q15-59 67-85v85Z" fill="#575e8d"/>
  <use href="#leaf" transform="translate(591 237) rotate(-99) scale(1.2)"/>
  <use href="#leaf" transform="translate(565 251) rotate(-138) scale(1.2)"/>
  <use href="#leaf" transform="translate(607 220) rotate(-73) scale(1.3)"/>
  <use href="#leaf" transform="translate(625 198) rotate(-113)"/>
  <use href="#leaf" transform="translate(619 244) rotate(-153) scale(1.75)" fill="#9b9cc3"/>
  <use href="#leaf" transform="translate(573 260) rotate(-157) scale(1.65)" fill="#8489b4"/>
</g>
<g fill="#f9dfa3"><circle cx="558" cy="222" r="3.1"/><circle cx="552" cy="214" r="1.9"/><circle cx="603" cy="183" r="2.4"/></g>
</svg>`;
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
.cover{position:relative;isolation:isolate;overflow:hidden;border-radius:24px;background:linear-gradient(114deg,#fff0d8,#f8e6dd 55%,#dee0ec);min-height:244px;padding:38px 5%;display:flex;align-items:center}
.pond{position:absolute;inset:0 0 0 auto;height:100%;width:59%;z-index:-2;mask-image:linear-gradient(90deg,transparent,#000 26%);-webkit-mask-image:linear-gradient(90deg,transparent,#000 26%)}
.eyebrow{gap:15px;color:#825439;font-size:13px;letter-spacing:2px}
.eyebrow i{display:inline-block;width:1px;height:12px;transform:rotate(23deg);background:#b79072}
h1{font-size:clamp(33px,3.4vw,46px);margin:9px 0 10px;line-height:1.4;color:#422f42;letter-spacing:1px}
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
.trail{color:var(--violet);font-size:14px;display:inline-block;margin-top:10px;text-underline-offset:4px}
footer{font-size:13px;flex-wrap:wrap;gap:4px 12px;padding-bottom:26px}
@media (max-width:950px){
  .cover{min-height:216px;padding:28px 4.5%}
  .cover p{font-size:15px}
  .pond{width:59%;height:auto;inset:auto 0 0 auto;mask-image:linear-gradient(90deg,transparent,#000 27%),linear-gradient(transparent,#000 16%);mask-composite:intersect}
  .cover{background:linear-gradient(115deg,#fff0d8,#f8e6dd 52%,#c8cce7)}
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
@media (max-width:670px){
  .cover{display:block;min-height:0;padding:0 0 20px;border-radius:20px;background:linear-gradient(135deg,#f9dfd3 0%,#c6cce8 38%,#ffedd8 65%)}
  .cover:after{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(0deg,#ffeedb 0,#ffeedb 42%,transparent 68%)}
  .pond{position:relative;display:block;width:112%;height:auto;inset:auto;margin:-1% 0 -3% -12%;mask-image:none;-webkit-mask-image:none}
  .intro{padding:0 5.5%}
  .eyebrow{font-size:12px;gap:12px;letter-spacing:1.2px}
  h1{font-size:clamp(24px,6.9vw,33px);margin:4px 0 3px;letter-spacing:.5px}
  .cover p{font-size:14px;line-height:1.7}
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
  aside,footer,.pond{display:none}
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
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; connect-src 'none'">
<title>小鱼去查了什么 · 174</title>
<style>${css}</style>
<noscript><style>aside{display:none}.layout,section[hidden]{display:block!important}section{margin-bottom:16px}</style></noscript>
</head><body><main>
<header><strong class="brand">${star}Agent Soul</strong><span>生活手记　·　174</span></header>
<div class="cover">
  ${pond}
  <div class="intro">
    <div class="eyebrow">小鱼的方向<i></i>离线实验</div>
    <h1>小鱼去查了什么？</h1>
    <p>五月八日，栖灯院的雨停了。<br>哪边的石阶先干？两份手记各有说法。</p>
    <a class="trail" href="#ferry">再去渡口看看，纸条的事有下文了 ↓</a>
  </div>
</div>
<div class="layout">
  <aside>
    <h2 id="selection">换一种情形</h2>
    <nav aria-labelledby="selection">${buttons}</nav>
    <p>七次回放，同一个问题。<br>看看每次能读到哪一步。</p>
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
