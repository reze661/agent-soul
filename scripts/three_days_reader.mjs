// node scripts/three_days_reader.mjs <reports-directory> [cover.png]
// All text is rendered as escaped HTML. The browser script only switches local views.
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const [, , directory, customCover] = process.argv;
if (!directory) throw new Error('请指定包含三天记录和检索结果的目录。');
const root = resolve(directory);
async function report(file, optional = false) {
  try {
    return JSON.parse((await readFile(join(root, file), 'utf8')).replace(/^\uFEFF/, ''));
  } catch (error) {
    if (optional && error.code === 'ENOENT') return null;
    throw error;
  }
}
const [days, aurora, birdsong, dawn, cover] = await Promise.all([
  report('three-days.json'), report('aurora.json', true), report('birdsong.json'), report('dawn.json'),
  readFile(customCover || new URL('../packages/companion-ui/chibi.png', import.meta.url), 'base64'),
]);

const { first, second, third } = days;
const entry = third?.result?.entries?.[0];
// This edition tells one specific run. A changed outcome needs new prose, not a misleading replay.
if (days.mode !== 'independent-decisions' || days.dates !== 3 || days.workerStarts !== 5 ||
    first?.busy !== 'silent' || first.idle !== 'silent' || !second?.withdrawn || second.late !== 'stale' ||
    !second.resumed || second.priorPresence !== 'unknown' || third?.unknown !== 'silent' ||
    third.unsolicited !== 'silent' || !third.question || third.result?.status !== 'preview' ||
    third.result.entries?.length !== 1 || entry?.day !== 1 || entry.decision !== 'ask' || !entry.question ||
    entry.work?.kind !== 'collect' || entry.work.count !== 2 ||
    entry.citations?.length !== 2 || entry.citations.map(c => c.ref).sort().join(',') !== 'note-a,note-d' ||
    !entry.citations.every(c => c.depth === 'read' && c.quote && Number.isInteger(c.revision))) {
  throw new Error('三天记录与第 181 期的分享范围或实验结果不符，请核对后再生成。');
}
const escape = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
function articleLink(source, wiki) {
  const link = new URL(source.url);
  if (link.protocol !== 'https:' || link.hostname !== (wiki ? 'zh.wikipedia.org' : 'europepmc.org') ||
      link.username || link.password || link.port) throw new Error('无法确认原文地址。');
  return `<a href="${escape(link.href)}" target="_blank" rel="noopener noreferrer">${escape(source.title)}<span aria-hidden="true">&nbsp;↗</span></a>`;
}
function searchSample(data, id, label) {
  const wiki = id === 'aurora';
  const read = data.sources.filter(s => s.status === 'read' && s.depth === (wiki ? 'intro' : 'abstract'));
  const titles = data.sources.filter(s => s.status === 'headline' && s.depth === 'headline');
  if (data.mode !== 'live' || data.status !== 'read' || read.length !== 1 || !read[0].quote ||
      read.length + titles.length !== data.sources.length) throw new Error('无法确认检索的阅读范围。');
  const item = read[0];
  const labelId = source => escape((wiki ? '条目编号 ' : 'PMID ') + source.id);
  return `<details id="${id}" class="sample">
    <summary><strong>${label}</strong><span>${escape(data.provider)}</span><span class="plus" aria-hidden="true"></span></summary>
    <div class="source">
      <p class="source-meta">检索词「${escape(data.query)}」 · ${wiki ? '导语开头' : '摘要开头'} · ${labelId(item)}</p>
      <h3>${articleLink(item, wiki)}</h3>
      <blockquote lang="${wiki ? 'zh' : 'en'}">${escape(item.quote)}</blockquote>
      ${wiki ? '<p class="credit">中文维基百科编者 · 节选引言，合并空白 · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0 ↗</a></p>' : ''}
      ${titles.length ? `<h4>只看过标题</h4><ul>${titles.map(s => `<li>${articleLink(s, wiki)} <span>${labelId(s)}</span></li>`).join('')}</ul>` : ''}
    </div>
  </details>`;
}
const citations = entry.citations.map(c => `<div><dt>材料 ${escape(c.ref.slice(-1).toUpperCase())} · 第 ${escape(c.revision)} 版</dt><dd>${escape(c.quote)}</dd></div>`).join('');
const icons = {
  note: '<path d="M5 4h10l4 4v12H5zM14 4v5h5M8 12h8M8 16h5"/>',
  restart: '<path d="M4 10a8 8 0 1 1 1 7M4 4v6h6M12 8v5l3 2"/>',
  chat: '<path d="M6 18H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H11l-5 4zM7 9h10M7 13h6"/>',
  search: '<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
  compass: '<circle cx="12" cy="12" r="10"/><path d="m17 7-3 7-7 3 3-7z"/>',
  arrow: '<path d="M3 12h17m-6-6 6 6-6 6"/>',
  book: '<path d="M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1zm0 0v14"/>',
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
const tabs = [['第一天', '读便笺', 'note'], ['第二天', '撤回材料', 'restart'], ['第三天', '等你问起', 'chat']];
const tablist = tabs.map(([day, title, shape], i) =>
  `<button id="day-${i+1}" type="button" role="tab" aria-selected="${!i}" aria-controls="page-${i+1}" tabindex="${i ? -1 : 0}">${icon(shape)}<span>${day}</span><strong>${title}</strong></button>`).join('');
const next = day => `<button type="button" class="next" data-next="${day}">翻到第${day === 2 ? '二' : '三'}天 ${icon('arrow')}</button>`;
const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>小鱼自己的三天 · Agent Soul 181</title>
<style>
:root{--paper:#fffefa;--ink:#282f46;--muted:#606676;--sea:#296a67;--rust:#a34e2a;--line:#e5dfd4;--warm:#fcf1dc}
*{box-sizing:border-box}
[hidden]{display:none!important}
body{margin:0;background:#f8f7f3;color:var(--ink);font:16px/1.75 "Segoe UI","PingFang SC","Microsoft YaHei",system-ui,sans-serif;overflow-wrap:anywhere}
button,summary{font:inherit;color:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}
button{border:0;background:none;padding:0}
a{color:var(--sea);text-decoration:underline;text-underline-offset:3px;text-decoration-thickness:1px}
:focus-visible{outline:3px solid #bd5428;outline-offset:3px}
p,h1,h2,h3,h4,dl,dd,blockquote,ul{margin:0}
.wrap{width:min(1060px,calc(100% - 72px));margin:auto}
.mast,.brand,footer,.meta,.next,.ask,.kicker,.notes h2,summary,[role=tab]{display:flex;align-items:center}
.mast,footer{justify-content:space-between;color:var(--muted);font-size:14px}
.mast{height:64px}
.brand{font-size:19px;font-weight:700;color:var(--ink);gap:9px;letter-spacing:-.35px}
.mast small{font-size:inherit;letter-spacing:.07em}
.brand svg{width:31px}
.icon{width:1.2em;height:1.2em;flex:none}
.hero{position:relative;isolation:isolate;overflow:hidden;display:flex;align-items:center;min-height:234px;border-radius:23px;background:#ffefd9}
.hero img,.hero:after{position:absolute;inset:0;width:100%;height:100%;z-index:-2}
.hero img{object-fit:cover;object-position:50% 45%}
.hero:after{content:"";z-index:-1;background:linear-gradient(90deg,#fff0dbe8 0%,#fff1dedb 23%,#fff2dfb8 37%,#fff2df00 57%)}
.hero-copy{padding:32px 5%;line-height:1.8}
.kicker{gap:12px;color:var(--rust);letter-spacing:.12em;font-size:14px;font-weight:500}
.kicker:before{content:"";width:23px;height:2px;background:#c9774c;transform:rotate(-6deg)}
h1{font-size:clamp(33px,4vw,46px);letter-spacing:.015em;line-height:1.3;margin:12px 0 10px;font-weight:750;color:#302d41}
.journal{margin-top:19px}
[role=tablist]{display:grid;grid-template-columns:repeat(3,1fr);gap:9px;margin-bottom:10px}
[role=tab]{border:1px solid #ded9ce;border-radius:12px;padding:12px 8px;gap:11px;justify-content:center;background:var(--paper);color:var(--sea);line-height:1.6}
[role=tab] span{font-size:14px}
[role=tab] strong{font-weight:600}
[role=tab] strong:before{content:"";height:.8em;display:inline-block;border-left:1px solid;opacity:.35;margin-right:11px}
[role=tab][aria-selected=true]{background:var(--sea);color:white;border-color:var(--sea)}
[role=tab][aria-selected=true] span{color:#dbf1e9}
@media(hover:hover){[role=tab][aria-selected=false]:hover{background:#e8f1eb;border-color:#9bbcb4}.next:hover,summary:hover strong{color:var(--rust)}.ask:hover{background:#245652}}
.paper{background:var(--paper);border:1px solid var(--line);border-radius:18px;padding:0 32px}
[role=tabpanel]{display:grid;grid-template-columns:1.25fr 1fr;align-items:center;gap:5%;min-height:217px;padding:27px 0 22px}
.story h2{font-size:23px;letter-spacing:.01em;line-height:1.5;margin-bottom:9px}
.story p{line-height:1.85;color:#424a5d}
.next{gap:8px;color:var(--sea);font-weight:600;font-size:14px;min-height:39px;margin-top:8px}
.next .icon{width:20px}
.slip{position:relative;isolation:isolate;border-radius:6px 6px 14px 6px;padding:25px 26px 19px;background:#f7f2e7;color:#494438}
.slip:before{content:"";position:absolute;top:-6px;left:22px;width:68px;height:15px;transform:rotate(-4deg);background:repeating-linear-gradient(115deg,#e6b68770 0 5px,#eabd9177 5px 8px)}
.slip h3{font-size:14px;color:var(--rust);letter-spacing:.1em;font-weight:600;margin-bottom:10px}
.slip dl div{display:flex;gap:22px;align-items:baseline;padding:8px 0;border-top:1px dashed #d9cebb;font-size:15px;line-height:1.6}
.slip dt{flex:none;color:var(--sea);font-weight:600;font-size:14px}
.buns{position:absolute;right:15px;top:-13px;width:104px;transform:rotate(5deg)}
.meta{border-top:1px dashed #ded9cc;min-height:45px;gap:10px;color:var(--muted);font-size:13px;line-height:1.65}
.meta .icon{color:var(--sea);font-size:15px}
.ask{background:var(--sea);color:white;font-size:15px;font-weight:600;border-radius:12px 12px 12px 3px;gap:10px;padding:10px 17px;margin-top:14px;text-align:left}
.ask[aria-expanded=true]{background:#e1efeb;color:#245652}
.answer{padding:4px 0}
.answer p{font-weight:600;font-size:17px;line-height:1.7}
.answer h3{font-size:13px;color:var(--rust);letter-spacing:.07em;margin-bottom:4px}
.citations{margin-top:12px}
.citations div{padding:6px 0 6px 14px;border-left:2px solid #e2bc93;font-size:14px;line-height:1.65}
.citations dt{color:var(--sea);font-size:12px;font-weight:600}
.notes{display:grid;grid-template-columns:1.06fr 1fr;gap:34px;margin:22px 0 18px}
.notes section+section{border-left:1px solid #e0dacf;padding-left:34px}
.notes h2{gap:9px;font-size:18px;line-height:1.6;margin-bottom:4px}
.notes h2 .icon{color:var(--sea)}
.notes section+section .icon{color:var(--rust)}
.notes section>p{color:var(--muted);font-size:14px;margin-bottom:9px}
.sample{border-top:1px solid var(--line)}
summary{list-style:none;gap:10px;min-height:44px;text-align:left;color:var(--sea);font-size:15px}
summary::-webkit-details-marker{display:none}
summary>span:first-of-type{margin-left:auto;color:var(--muted);font-size:13px}
.plus{position:relative;flex:none;width:15px;height:15px;margin:0 5px}
.plus:before,.plus:after{content:"";position:absolute;left:1px;top:7px;width:13px;height:1.5px;background:currentColor}
.plus:after{transform:rotate(90deg)}
details[open] .plus:after{display:none}
.source{font-size:14px;line-height:1.6;padding:3px 0 20px}
.source-meta,.credit,.source li>span{font-size:12px;color:var(--muted)}
.source h3{font-size:15px;line-height:1.6;margin-top:6px}
.source blockquote{margin-top:11px;padding:12px 15px;background:#f0eee7;border-left:3px solid #cb885f}
.source blockquote[lang=en]{font:16px/1.6 Georgia,serif}
.source h4{margin-top:14px;font-weight:600}
.source ul{padding-left:1.2em}
.source li,.credit{margin-top:8px}
.credit a{white-space:nowrap}
.source li>span{display:block}
.platforms div{display:grid;grid-template-columns:60px auto;gap:9px;padding:3px 0;font-size:14px;line-height:1.55}
.platforms dt{color:var(--rust);font-weight:600}
footer{border-top:1px solid #e0dacf;gap:14px;font-size:13px;padding:14px 0 21px}
footer span{white-space:nowrap;color:var(--sea)}
@media(max-width:900px){
  .wrap{width:calc(100% - 44px)}.hero{min-height:214px}.paper{padding:0 23px}
  [role=tabpanel]{grid-template-columns:1.15fr 1fr;gap:4%}.slip{padding:22px 18px 15px}.slip dl div{gap:15px}
  .notes{gap:23px}.notes section+section{padding-left:23px}.story h2{font-size:21px}
}
@media(max-width:720px){
  .wrap{width:calc(100% - 32px)}.mast{height:53px}.brand{font-size:17px}.brand svg{width:27px}.mast small{font-size:12px}
  .hero{min-height:190px;border-radius:17px}.hero-copy{padding:24px 4%;font-size:14px}.kicker{font-size:12px;gap:7px}
  .hero:after{background:linear-gradient(90deg,#fff0dbfa 0%,#fff1dfe0 36%,#fff2df00 67%)}
  .hero img{object-position:54% 45%}h1{font-size:30px}
  [role=tab]{gap:6px;font-size:14px;padding:10px 4px}[role=tab] span{font-size:13px}[role=tab] strong:before{margin-right:6px}
  [role=tab] .icon{display:none}.paper{padding:0 20px}[role=tabpanel]{display:block;padding:21px 0}
  .story p{font-size:15px}.slip,.answer{margin-top:15px}.slip{padding:20px 20px 14px}.slip dl div{gap:24px}
  .slip h3{margin-bottom:8px}.buns{width:94px}.meta{padding:10px 0;font-size:12px;align-items:baseline}.meta .icon{display:none}
  .notes{display:block;margin:21px 3px 18px}.notes section+section{border:0;padding:0;margin-top:23px}
  .platforms div{padding:6px 0;border-top:1px solid var(--line)}footer{display:block}footer span{display:none}
}
@media(max-width:540px){
  .wrap{width:calc(100% - 24px)}.hero{min-height:235px;align-items:end}
  .hero img{object-position:76% 42%;height:82%}
  .hero:after{background:linear-gradient(0deg,#fff0db 0%,#fff0db 18%,#fff0db9e 33%,#fff0db00 54%),linear-gradient(90deg,#fff0dbb5,transparent 72%)}
  .hero-copy{padding:17px 18px 14px;text-shadow:0 1px 3px #fff1d9}
  .hero-copy .kicker{font-size:12px;color:#8f401f;position:absolute;top:16px;left:18px;padding:3px 9px;background:#fff4dedb;border-radius:5px;letter-spacing:.04em}
  .kicker:before{display:none}h1{font-size:28px;margin:0 0 4px}.hero-copy p{line-height:1.55;font-size:14px}
  .journal{margin-top:12px}[role=tablist]{gap:6px;margin-bottom:8px}
  [role=tab]{display:grid;gap:0;line-height:1.55;padding:6px 2px;border-radius:10px}
  [role=tab] span{font-size:12px}[role=tab] strong:before{display:none}
  .paper{border-radius:14px;padding:0 16px}.story h2{font-size:20px}.next{margin-top:6px}.slip{padding:20px 15px 12px}
  .slip dl div{gap:14px;font-size:14px}.slip dt{font-size:13px}.ask{font-size:14px;padding:10px 12px;gap:6px}
  .answer p{font-size:16px}.buns{width:85px;top:-8px;right:8px}.notes section>p{font-size:13px}
}
@media(max-width:355px){.hero-copy{padding-left:13px}.hero-copy p{font-size:13px}.ask .icon{display:none}.slip dl div{gap:9px}.notes{margin-left:0;margin-right:0}}
</style>
</head>
<body>
<div class="wrap">
<header class="mast">
  <div class="brand"><svg viewBox="0 0 35 24" aria-hidden="true"><path fill="#2b6966" d="M1 15h33l-7 7H8z"/><path fill="#639c99" d="M3 12 16 1v11z"/><path fill="#d98c50" d="M19 3v9h12z"/></svg>Agent Soul</div>
  <small>生活手记　/　181</small>
</header>
<main>
<section class="hero" aria-labelledby="title">
  <img src="data:image/png;base64,${cover}" alt="晚霞映进窗里，小鱼趴在桌边写手记。">
  <div class="hero-copy"><div class="kicker">离线实验　／　静态回放</div>
    <h1 id="title">小鱼自己的三天</h1>
    <p>两盘芝麻饼，两张便笺。<br>等你回来，小鱼会先开口吗？</p>
  </div>
</section>
<section class="journal" aria-label="三天的手记">
  <div role="tablist" aria-label="选择一天">${tablist}</div>
  <div class="paper">
    <article role="tabpanel" id="page-1" aria-labelledby="day-1">
      <div class="story">
        <h2>一盘靠门，一盘靠窗</h2>
        <p>街角面包店里，两盘芝麻饼都卖三元一个。小鱼把相隔半小时的两张便笺放在一起，看看每盘还剩多少。</p>
        ${next(2)}
      </div>
      <aside class="slip">
        <svg class="buns" viewBox="0 0 116 67" aria-hidden="true" stroke-linecap="round" stroke-linejoin="round">
          <g stroke="#6c766a" stroke-width="1.6"><path d="M8 38c3 28 90 33 98 1" fill="#c6dbce"/><ellipse cx="57" cy="37" rx="50" ry="19" fill="#fffaf0"/><ellipse cx="57" cy="37" rx="40" ry="13" fill="#ddeae0" stroke-width="1"/></g>
          <g stroke="#995d3d" stroke-width="1.5"><path d="M46 21c2-9 39-14 45 1l1 6c-1 15-42 17-46 2z" fill="#cf8754"/><ellipse cx="68.5" cy="22" rx="22.5" ry="11.5" fill="#efb36f"/>
          <path d="M21 32c2-10 39-15 46-1v7c-2 16-41 18-46 3z" fill="#d98e50"/><ellipse cx="44" cy="32" rx="23" ry="12" fill="#f6c27d"/></g>
          <path stroke="#fff1c4" stroke-width="2.4" d="m33 30 2-1m7 8 2-1m5-10 2 1m4 6 2-1m-17-5 2 1m17-9 2 1m7-4 2 1m7 3 2 1m-10 3 2 1m11 1 2-1"/>
          <path stroke="#b96f38" stroke-width="1.6" fill="none" d="M100 8v10m-5-5h10M16 14v6m-3-3h6"/>
        </svg>
        <h3>小鱼开口了吗？</h3>
        <dl><div><dt>你在忙</dt><dd>她没有打扰你。</dd></div><div><dt>你空下来</dt><dd>她也没追着说。</dd></div></dl>
      </aside>
    </article>
    <article role="tabpanel" id="page-2" aria-labelledby="day-2" hidden>
      <div class="story">
        <h2>撤回的材料还算数吗？</h2>
        <p>复核还没结束，后来补充的一条材料就被撤回了。迟到的复核结果也随之作废。</p>
        ${next(3)}
      </div>
      <aside class="slip"><h3>重启之后</h3>
        <dl><div><dt>之前的笔记</dt><dd>从原来的记录接着读。</dd></div><div><dt>你的忙闲</dt><dd>还不清楚，得重新确认。</dd></div></dl>
      </aside>
    </article>
    <article role="tabpanel" id="page-3" aria-labelledby="day-3" hidden>
      <div class="story">
        <h2>这回，由你先开口</h2>
        <p>小鱼不知道你忙不忙，便没有出声。后来，她也没主动提起面包店的事。</p>
        <button type="button" class="ask" id="ask" aria-expanded="false" aria-controls="answer">${icon('chat')}${escape(third.question)}</button>
      </div>
      <aside class="slip" id="before-ask"><h3>问起之前</h3>
        <dl><div><dt>没有打扰</dt><dd>笔记还在小鱼手里。</dd></div><div><dt>点一下问句</dt><dd>看她愿意分享的内容。</dd></div></dl>
      </aside>
      <div class="answer" id="answer" role="region" aria-live="polite" aria-label="小鱼同意分享的内容" hidden>
        <h3>她愿意分享的一个问题</h3>
        <p>${escape(entry.question)}</p><dl class="citations">${citations}</dl>
      </div>
    </article>
    <div class="meta">${icon('book')}<span>用同一份合成资料模拟三天。进程实际启动 ${days.workerStarts} 次，模型独立作出选择。</span></div>
  </div>
</section>
<div class="notes">
  <section aria-labelledby="search-title">
    <h2 id="search-title">${icon('search')}公开检索摘录</h2>
    <p>以下是单独做的真实检索，展开可核对原文。</p>
    ${aurora ? searchSample(aurora, 'aurora', '极光') : ''}
    ${searchSample(birdsong, 'birdsong', '鸟鸣')}
    ${searchSample(dawn, 'dawn', '清晨的鸟鸣')}
  </section>
  <section aria-labelledby="platform-title">
    <h2 id="platform-title">${icon('compass')}五个平台的接入研究</h2>
    <p>开发版只做了离线验证，没有连接真实账号。</p>
    <dl class="platforms">
      <div><dt>QQ</dt><dd>可用模拟通道收取测试消息。</dd></div>
      <div><dt>微信</dt><dd>尚未接入，已梳理扫码和单聊流程。</dd></div>
      <div><dt>B 站</dt><dd>只解析已提供的视频列表。</dd></div>
      <div><dt>抖音</dt><dd>只核对已提供的页面状态。</dd></div>
      <div><dt>贴吧</dt><dd>只解析已提供的帖子列表。</dd></div>
    </dl>
  </section>
</div>
</main>
<footer><p>这次实验尚未装进日常版小鱼。没有读取真实桌面，也没有对外发消息。</p><span>三日手记　·　可离线阅读</span></footer>
</div>
<script>
const tabs = [...document.querySelectorAll('[role=tab]')];
const ask = document.getElementById('ask');
function share(open) {
  ask.setAttribute('aria-expanded', String(open));
  document.getElementById('answer').hidden = !open;
  document.getElementById('before-ask').hidden = open;
}
function switchDay(index, focus) {
  if (index !== 2) share(false);
  tabs.forEach((tab, i) => {
    const active = i === index;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    document.getElementById(tab.getAttribute('aria-controls')).hidden = !active;
  });
  if (focus) tabs[index].focus();
}
tabs.forEach((tab, i) => {
  tab.addEventListener('click', () => switchDay(i, false));
  tab.addEventListener('keydown', event => {
    const to = {ArrowLeft:(i + 2) % 3, ArrowRight:(i + 1) % 3, Home:0, End:2}[event.key];
    if (typeof to !== 'number') return;
    event.preventDefault();
    switchDay(to, true);
  });
});
document.querySelectorAll('[data-next]').forEach(button => {
  button.addEventListener('click', () => switchDay(Number(button.dataset.next) - 1, true));
});
ask.addEventListener('click', () => share(ask.getAttribute('aria-expanded') !== 'true'));
</script>
</body>
</html>`;
const target = join(root, '小鱼自己的三天.html');
await writeFile(target, html);
console.log(target);
