// Original animated illustration. All geometry is expressed in a 960 x 540 viewBox.
'use strict';
const { sin, cos, PI, min, max, pow, sqrt } = Math;
const rad = PI / 180;
const clamp = x => min(1, max(0, x));
const mix = (a,b,u) => a+(b-a)*u;
const smooth = t => (t=clamp(t), t*t*(3-2*t));
function tween(f, keys, linear=false) {
  if (f <= keys[0][0]) return keys[0][1];
  for(let i=1; i<keys.length; ++i) {
    const [x,y] = keys[i-1], [a,b] = keys[i];
    if(f<=a) return mix(y,b,linear?(f-x)/(a-x):smooth((f-x)/(a-x)));
  }
  return keys.at(-1)[1];
}
function rnd(seed) {
  return () => ((seed = Math.imul(1664525,seed) + 1013904223 >>> 0) / 4294967296);
}
const color = c => c[0] === '@' ? 'url(#'+c.slice(1)+')' : c;
const path = (d,fill='none',stroke='none',width=1,attr='') => `<path d="${d}" fill="${color(fill)}" stroke="${color(stroke)}" stroke-width="${width}" ${attr}/>`;
const line = (d,s,w=2,attr='')=>path(d,'none',s,w,attr);
const el = (x,y,a,b,c,s='none',w=1,attr='')=>`<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="${color(c)}" stroke="${color(s)}" stroke-width="${w}" ${attr}/>`;
const dot = (x,y,a,c,attr='')=>el(x,y,a,a,c,'none',1,attr);
const box = (x,y,w,h,c,r=0,attr='')=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${color(c)}" ${attr}/>`;
const group = (inner,tr='',attr='')=>`<g transform="${tr}" ${attr}>${inner}</g>`;
const mov = (x,y,a=0,sx=1,sy=sx)=>`translate(${x} ${y}) rotate(${a}) scale(${sx} ${sy})`;
const op = n => `opacity="${clamp(n)}"`;
const clip = n=> `clip-path="url(#${n})"`;
const grad = (id, colors, coords='x2="0%" y2="100%"',type='linear') =>
  `<${type}Gradient id="${id}" ${coords}>${colors.map((c,i)=>{
    const [v,a=1,o=i/(colors.length-1)] = c.split(':');
    return `<stop offset="${o}" stop-color="${v}" stop-opacity="${a}"/>`;
  }).join('')}</${type}Gradient>`;
const horizontal = 'x2="100%" y2="0%"', diag='x1="25%" y1="0%" x2="65%" y2="100%"';
const ink='#7c3e38', tabby='#d96833', cream='#fff1d5', light='#ffe1a8', espresso='#4c3038';
const skull = 'M-109 -40 C-111 -62 -116 -96 -110 -115 Q-106 -130 -94 -125 C-75 -118 -48 -99 -34 -85 Q-5 -92 29 -84 C45 -104 66 -121 84 -123 Q94 -125 99 -114 C107 -96 106 -59 104 -37 Q118 -16 118 6 L126 10 L118 18 L124 23 L112 29 C106 63 70 80 27 85 C-31 92 -90 84 -108 47 L-124 43 L-118 34 L-130 28 L-119 21 C-125 1 -121 -21 -109 -40 Z';
const torso = 'M250 250 C192 260 139 300 140 368 Q141 384 151 396 L143 399 L153 406 C158 421 185 429 212 429 L337 429 Q374 415 382 371 C397 312 368 277 338 264 Z';
const mugBody = 'M-55 -111 C-54 -82 -52 -42 -48 -17 Q-46 -2 -37 0 Q0 6 37 0 Q46 -2 48 -17 C52 -42 54 -82 55 -111 Q0 -95 -55 -111Z';
const defs = `<defs>
  ${grad('sky',['#918dc5','#e698ae:1:0.32','#ffbf98:1:0.62','#ffe6ac'])}
  ${grad('aura',['#fffbc4:1','#ffdf92:0.58','#ffe798:0'],'cx="50%" cy="50%" r="50%"','radial')}
  ${grad('cloud',['#ffe5cb','#ffbbac'])}
  ${grad('ocean',['#dc9ba3','#fcba9b:1:0.26','#c9919b:1:0.64','#9485a1'])}
  ${grad('sill',['#ffedc2','#ffcb97','#ed9769'])}
  ${grad('drape',['#ab7183','#ed9a91:1:0.4','#ffd5aa:1:0.8','#efa08b'],horizontal)}
  ${grad('desk',['#e39768','#ffc08b:1:0.33','#ffcf95:1:0.69','#ef986c'])}
  ${grad('coat',['#ffc361','#f39b49:1:0.46','#de733a'])}
  ${grad('cheek',['#fff9df','#ffebca','#f8c88f'])}
  ${grad('back',['#ffba5a','#ed883c','#d66b37'],diag)}
  ${grad('seaGlass',['#3f8391','#5bb4bf:1:0.26','#7ed3d4:1:0.67','#9ae4df:1:0.86','#4ba3b1'],horizontal)}
  ${grad('inside',['#245572','#48879c','#89cdcf'])}
  ${grad('eye',['#392c38','#452b38:1:0.6','#b96a3c:1:0.93','#f3b251'])}
  ${grad('iris',['#312331','#503338'])}
  ${grad('pot',['#af6464','#dd8170:1:0.35','#f8ac78:1:0.74','#f4c184'],horizontal)}
  ${grad('leaf',['#558083','#77a48f','#a5c28f'],diag)}
  ${grad('gold',['#fff3ab','#ffc340','#d87c2e'])}
  ${grad('shadow',['#83353f:0.44','#963d39:0.23','#aa513f:0'],'cx="50%" cy="50%" r="50%"','radial')}
  ${grad('blush',['#f87d68:0.6','#fa836f:0.33','#ff956e:0'],'cx="50%" cy="50%" r="50%"','radial')}
  <clipPath id="skull">${path(skull,'white')}</clipPath>
  <clipPath id="torso">${path(torso,'white')}</clipPath>
  <clipPath id="mug">${path(mugBody,'white')}</clipPath>
  <clipPath id="vista">${box(48,-4,857,337,'white')}</clipPath>
</defs>`;
function shine(x,y,size,fill,alpha=1) {
  return group(path('M0 -1 Q0 0 .7 0 Q0 0 0 1 Q0 0 -.7 0 Q0 0 0 -1Z',fill),mov(x,y,0,size),op(alpha));
}
function cloud(x,y,sx,sy,a) {
  return group(path('M-122 0 Q-120 -7 -94 -9 Q-93 -19 -64 -19 Q-46 -21 -39 -15 C-29 -45 12 -51 29 -27 Q54 -32 63 -15 Q89 -17 90 -10 Q126 -9 129 -3 Q105 1 77 1 L-97 3Z','@cloud')
   +line('M-93 -10 Q-86 -21 -62 -18 M-40 -15 C-32 -41 11 -50 29 -27 Q55 -33 64 -13','#fff1d0',2.2),mov(x,y,0,sx,sy),op(a));
}
function exterior(f) {
  const u=f/24;
  let v=box(0,-6,960,253,'@sky');
  v+=el(681,166,258,230,'@aura')+el(681,166,126,127,'@aura');
  v+=cloud(236+u*1.8,103,1.45,1.55,.67)+cloud(729+u*1.6,84,1,.65,.64)+cloud(475+u,154,.84,.63,.57);
  v+=dot(681,170,47,'#fff7bf')+dot(681,170,43,'#fffccc',op(.83));
  v+=cloud(854+u*2.1,155,1.15,.87,.89);
  v+=path('M0 210 Q70 149 107 161 Q143 169 158 167 Q185 162 269 209 L320 209 L335 198 Q355 190 383 190 L444 216 L531 220 Q587 203 611 214 Q626 218 642 224 L649 246 L0 246 Z','#be8794');
  v+=path('M696 238 Q727 223 751 221 Q779 219 793 211 Q823 193 840 196 Q883 174 934 196 L960 244 Z','#c68796');
  v+=path('M0 220 Q88 204 124 193 Q155 187 185 213 Q226 208 247 213 Q298 209 355 237 L0 255 Z M733 237 Q756 231 779 231 Q799 219 828 219 Q883 195 930 192 L960 246Z','#936d87');
  v+=box(0,236,960,104,'@ocean')+line('M0 236 H960','#fff2be',2.4);
  const rng = rnd(123);
  for(let i=0;i<125;i++) {
    const x=90+805*rng(), y=240+rng()*86, l=rng()*30+3;
    v+=el(x+2.5*sin(2*u+i),y,l,.6+rng()*.7,i%3?'#ffdcaa':'#ffecd6','none',1,op(.13+.25*rng()));
  }
  for(let i=0;i<64;i++) {
    const y=238+rng()*89, x=681+(rng()-.5)*(74+.8*(y-238));
    v+=el(x+4*sin(i+u*1.6),y,rng()*15+2,.9+rng(),i%2?'#ffefb2':'#fffbcd','none',1,op(.46+.31*sin(i+u*3)));
  }
  for(let i=0;i<7;i++) v+=shine(644+rng()*80,241+rng()*64,3+4*rng(),'#fffbd1',.53+.47*sin(i*1.3+u*3));
  const sail=path('M-21 0 Q-18 6 -10 7 H13 L21 -1 Z','#925f6e')+line('M1 -33 V0','#966370',1.5)+path('M-1 -32 L-1 -4 L-19 -4 Q-10 -14 -1 -32 M4 -26 Q14 -17 17 -5 H4Z','#fff1cb')+path('M2 -33 L10 -30 L2 -28 Z','#d76862');
  v+=group(sail,mov(543+u*1.7,264+sin(u*2)*.6,1.5*sin(u*2),.8))+el(543+u*1.7,272,22,1,'#ffebc2');
  for(const [x,y,s] of [[545,95,.84],[581,76,.54],[520,71,.43]]) {
    let wing=-5.5+2.8*sin(u*3+x);
    v+=group(line(`M-13 ${wing} Q-5 ${wing-1} 0 2 Q6 ${wing-2} 14 ${wing-3}`,'#985e75',2.5),mov(x+u*4,y+3*sin(.7*u+x),-6,s),op(.78));
  }
  v+=path('M132 -5 H279 L78 258 H24 V120 Z M299 -5 H326 L81 317 H57 Z M783 -6 H831 L583 327 H536 Z','#fffad0','none',0,op(.10));
  return group(v,'',clip('vista'));
}
function windowFrame() {
  let a=box(0,0,960,357,'#f5b790')+box(9,0,934,345,'#d07c72');
  a+=box(32,-10,892,352,'#ffe1aa')+box(48,-5,855,334,'#975e75');
  return a;
}
function setting() {
  let a='';
  for(const x of [184,790]) {
    a+=box(x-6,-5,36,335,'#b06c76')+box(x-4,-5,30,335,'#ffe4af')+box(x+16,-5,10,335,'#efa47c')+line(`M${x-1} 0 v330`,'#fff5cc',3.5);
  }
  a+=box(34,321,888,18,'#ce7b72')+box(28,325,912,16,'#ffe2a6')+box(0,332,960,24,'@sill')+box(0,350,960,17,'#b46259');
  a+=line('M0 333H960','#ffedc2',4.5)+line('M0 346 H960','#f1a775',2);
  a+=path('M-5 -8 H161 Q141 102 111 192 Q99 229 76 241 Q108 280 138 326 Q57 355 -6 334 Z','@drape','#b17174',3);
  a+=path('M42 -6 Q51 101 25 217 L2 230 L-5 -6 Z M124 -2 Q110 129 69 226 C113 176 125 67 142 -6Z','#ffe0af','none',0,op(.55));
  a+=line('M157 0 C143 95 119 203 79 237 M78 252 Q104 277 132 323','#ffebbd',5);
  a+=path('M0 218 Q29 232 79 229 L87 249 Q42 257 0 239Z','#f1aa72','#b16b63',2.5);
  a+=path('M948 -8 H883 C887 90 889 141 915 210 Q933 234 945 238 Q910 269 891 325 Q917 340 963 334 L969 -10Z','@drape','#b67476',2.7);
  a+=line('M889 0 Q896 185 941 231 M945 248 Q913 285 898 322','#ffe0a4',5);
  a+=path('M917 225 Q941 230 969 215 V238 Q946 247 925 244Z','#efad73','#b37765',2.4);
  a+=el(850,332,77,9,'@shadow');
  for (const [x,y,angle,s] of [[843,260,-62,.8],[844,255,-38,1],[842,270,28,1.14],[860,263,58,1.1],[837,261,-15,1.17],[854,267,11,.74],[829,270,-76,.66]]) {
    a+=group(path('M0 10 Q-1 -7 -9 -26 C-38 -64 -16 -77 4 -95 Q28 -59 19 -42 Q15 -28 2 -19 Z','@leaf','#557176',2.5)+line('M0 7 Q-2 -24 4 -76 M2 -50 L-9 -62 M4 -61 L11 -70','#cfd09b',2),mov(x,y,angle,s));
  }
  a+=path('M796 262 L807 321 Q810 331 845 332 Q880 331 882 323 L896 262Z','@pot','#985958',2.8);
  a+=box(791,251,109,19,'#f4a275',7,'stroke="#a75c58" stroke-width="2.8"')+line('M799 254 H890','#ffd99b',3);
  a+=path('M808 289 Q815 297 822 289 Q829 297 836 289 Q843 297 850 289 Q857 297 864 289 Q871 297 878 289 L876 302 Q869 310 862 302 Q855 310 848 302 Q841 310 834 302 Q827 310 820 302 Q813 310 810 302Z','#ffe6af','none',1,op(.8));
  return a;
}
function tabletop() {
  let a=box(-5,362,970,187,'@desk')+line('M0 362 H960','#9e5351',4)+line('M0 366 H960','#ffe5ab',3.6);
  a+=path('M713 364 H852 L630 544 H349Z M883 363 H939 L823 542 H708Z','#ffe6a7','none',0,op(.47));
  a+=path('M0 363 H256 L101 537 H0 Z M285 365 H528 L246 541 H117 Z','#cd7461','none',0,op(.15));
  for(const y of [401,458,530]){
    a+=line(`M-5 ${y} Q468 ${y-1} 970 ${y}`,'#cc775b',1.9,op(.69))+line(`M-5 ${y+2} H970`,'#ffe2a3',2,op(.86));
  }
  const r=rnd(3);
  for(let i=0;i<75;i++) {
    let x=r()*1000-70,y=370+r()*163,a1=r()*2,a2=r()*2;
    a+=line(`M${x} ${y} q${35+r()*35} ${a1} ${75+r()*87} ${a2}`,i%2?'#bc6e54':'#ffe6b1',r()*1.4+.6,op(.13+r()*.23));
  }
  a+=line('M-6 487 Q69 492 88 486 T151 485 M850 417 Q895 413 928 419 T1000 421 M790 501 Q875 498 896 503 T980 504','#c57957',1.8,op(.39));
  a+=el(115,486,20,2.8,'none','#cd7553',1.4,op(.53))+el(115,486,7,1.2,'#c87552','none',1,op(.3));
  return a;
}
const bgBack=windowFrame(),bgFront=setting()+tabletop();

function eye(f, x, y, side, blink, look, alert) {
  const w=side===1?.90:1;
  const a=.95+.17*alert, gazeX=8.5*look, gazeY=6*look+1.2+sin(f*.1)*.4;
  let g=el(0,0,18,22,'#ffecc5',ink,3.6);
  g+=el(gazeX*.52,gazeY*.43,14.7,19.5,'@eye');
  g+=el(gazeX*.73,gazeY*.63,10.4+alert*1.75,15.9,'@iris');
  g+=el(-4+gazeX*.6,-7+gazeY*.38,5.7,6.9,'#fff9eb');
  g+=dot(5+gazeX*.63,-1+gazeY*.4,2.65,'#ffe8c0');
  g+=line('M-7 16 Q-2 20 5 18','#ffc461',2.6,op(.87));
  g+=line('M-17 -6 C-14 -26 10 -29 18 -9',espresso,4.2);
  const open=1-blink;
  const closed=line('M-15 3 Q-1 12 17 1',espresso,4.3);
  return group(open<.11?closed:group(g,mov(0,3*blink,0,1,max(.065,open))),mov(x,y,side*4,w*a,a));
}
function catHead(f, lean, alert) {
  const b=tween(f,[[0,0],[16,0],[19,1],[21,1],[24,0],[90,0],[94,1],[97,1],[100,0],[145,0],[149,1],[152,1],[156,0],[192,0]]);
  const look=tween(f,[[0,.48],[9,.95],[48,1],[78,.89],[98,1.1],[135,1.13],[143,.78],[150,0],[179,0],[184,.33],[191,.7]]);
  const tilt=tween(f,[[0,-3],[17,-4],[38,5],[63,2],[75,5],[88,2],[94,-5],[101,-8],[119,5],[141,8],[157,-3],[172,-5],[191,-1]]);
  const center=mov(327+lean*24-alert*9,221+4.7*lean+2.5*sin(f*.097)-10*alert,tilt);
  let h=path(skull,'@coat');
  let markings=path('M-125 3 Q-86 39 -49 34 C-11 33 0 -3 30 0 C51 0 60 17 72 20 Q97 24 120 11 L143 77 L22 114 L-105 80 Z','@cheek');
  markings+=path('M-54 -93 C-52 -64 -42 -55 -28 -50 Q-23 -50 -24 -55 Q-28 -72 -22 -92 Z M-13 -94 Q-14 -62 2 -46 Q6 -44 9 -51 Q11 -75 25 -91Z M38 -90 Q34 -76 32 -56 Q32 -50 38 -54 Q55 -66 61 -86 Z',tabby);
  markings+=path('M-126 -32 Q-83 -25 -74 -14 Q-90 -9 -128 -11 Z M-129 -2 Q-91 6 -79 16 Q-99 19 -128 14 Z M104 -30 Q91 -23 88 -14 Q111 -18 122 -23Z M114 -8 Q97 -1 96 9 Q112 6 122 2Z',tabby);
  markings+=path('M-123 -83 Q-87 -92 -65 -63 Q-66 -46 -109 -30Z M59 -68 Q87 -95 105 -84 L108 -33Z','#e77e3b');
  h+=group(markings,'',clip('skull'));
  h+=path('M-98 -53 Q-106 -86 -99 -111 Q-86 -109 -56 -78 Q-82 -70 -98 -53 Z M55 -78 Q74 -102 86 -108 Q94 -94 92 -57 Q79 -72 55 -78Z','#f59b88','#ad4f45',3.2);
  h+=path('M-97 -55 L-97 -77 L-85 -69 L-84 -80 L-68 -74 Q-85 -67 -97 -55 M64 -75 L79 -83 L80 -76 L90 -86 L91 -60Z','#ffe3b3');
  h+=line('M-94 -120 Q-73 -110 -36 -82 Q-10 -90 30 -81 M35 -84 Q71 -120 83 -118 Q94 -118 99 -91 M105 -38 Q115 -17 114 4','#ffe9a9',5.3,op(.89));
  h+=path(skull,'none',ink,4.7);
  const faceX=(look-1)*21, faceY=(look-1)*9;
  let face='';
  for(const [x,y] of [[-52,30],[90,25]]) {
    face+=el(x,y,29,15,'@blush');
    for(let j=-1;j<=1;j++) face+=line(`M${x-2+j*7} ${y-3} l-2.5 6`,'#e37e64',2.1,op(.76));
  }
  face+=line(`M-44 ${-24-alert*4} q8 -7 17 -4 M59 ${-31-alert*4} q9 -4 15 2`,'#a45a38',3.8);
  face+=eye(f,-20,3,-1,b,look,alert)+eye(f,64,0,1,b,look,alert);
  face+=path('M-7 34 Q-9 20 8 19 Q25 14 32 23 Q48 14 59 26 C76 44 54 53 32 49 Q3 56 -7 34Z','#fff5db');
  const mouth=tween(f,[[0,0],[89,0],[95,.72],[102,1],[123,.63],[131,0],[192,0]]);
  if(mouth>.02) face+=el(30,42,6,7*mouth,espresso)+el(30,42+3*mouth,3.8,2*mouth,'#fa9c8d');
  face+=line('M29 29 L29 35 Q24 44 15 37 M29 35 Q37 43 44 36',espresso,3.45);
  face+=path('M20 25 C21 21 36 21 38 24 Q40 26 32 32 Q29 35 26 32 Q19 28 20 25Z','#c46d65',espresso,2.9);
  face+=el(26,25,2.5,1.2,'#ffd0b2');
  for(let side of [-1,1]) for(let j=0;j<3;j++) face+=dot(30+side*(21+j*4),31+(j%2)*5,1.32,'#ad705b');
  h+=group(face,mov(faceX,faceY));
  h+=line('M-70 27 Q-108 20 -142 24 M-68 36 Q-112 36 -144 48 M-65 44 Q-99 51 -122 64 M93 26 Q121 20 147 24 M92 34 Q119 34 146 44 M90 41 Q116 48 132 57','#874c40',2.35);
  return group(h,center);
}
function tail(f,alert) {
  const u=f/24, dx=15*sin(u*2.3-.4)-18*alert, dy=10*sin(u*2.3)+14*alert;
  const endX=111+dx,endY=271-dy;
  const d=`M190 403 C117 432 55 392 58 333 C60 297 ${76+dx} ${endY+2} ${endX} ${endY}`;
  let a=line(d,ink,54)+line(d,'#f49b49',45);
  // A cubic tail is sampled so that its markings bend with the changing arc.
  const pt=(t,a,b,c,e)=>pow(1-t,3)*a+3*pow(1-t,2)*t*b+3*(1-t)*t*t*c+t*t*t*e;
  const loc=t=>t<1?[pt(t,190,117,55,58),pt(t,403,432,392,333)]:[pt(t-1,58,60,76+dx,endX),pt(t-1,333,297,endY+2,endY)];
  const arc=(lo,hi,c,w,round='butt')=>{
    let seg='';
    for(let i=0;i<=16;i++) seg+=(i?' L':'M')+loc(mix(lo,hi,i/16)).join(' ');
    return line(seg,c,w,`stroke-linecap="${round}"`);
  };
  a+=arc(.3,.41,tabby,45)+arc(.65,.76,tabby,45)+arc(1.04,1.21,tabby,45)+arc(1.49,1.99,cream,45)+dot(endX,endY,22.5,cream);
  return a;
}
function body(f,lean,alert) {
  let g=el(248,429,197,31,'@shadow')+el(242,426,154,17,'#9e5248','none',1,op(.24))+el(105,412,88,19,'@shadow');
  g+=tail(f,alert);
  let b=path(torso,'@back',ink,4.6);
  b+=group(path('M184 266 Q184 296 200 316 Q206 321 208 314 Q209 283 229 255Z M156 301 Q168 324 184 330 Q177 313 181 283Z M138 333 Q150 350 165 350 L151 310 Z',tabby)
   +path('M268 268 Q257 295 275 306 L264 310 Q273 332 289 340 L281 344 Q282 358 302 366 Q286 385 286 431 L397 447 L429 240Z','@cheek'),'',clip('torso'));
  b+=path('M183 342 Q196 320 226 329 Q254 335 254 371 Q255 396 236 403 Q263 402 266 417 Q269 430 244 431 H209 C182 430 166 421 160 411','@coat',ink,3.9);
  b+=path('M205 401 Q213 391 231 398 Q266 393 274 413 Q282 431 269 434 Q239 437 213 432 Q194 427 205 401 Z','@cheek',ink,3.8);
  b+=line('M231 432 Q229 423 233 420 M246 433 Q244 424 249 421','#ac644e',2.8);
  b+=path('M249 318 C248 343 260 373 264 403 Q261 426 286 429 Q302 432 320 422 Q329 407 314 389 L305 350','@coat',ink,4.2);
  b+=path('M261 398 Q279 386 310 392 C331 395 338 412 331 427 Q326 438 296 438 Q266 439 260 425 Q254 414 261 398 Z','@cheek',ink,4.2);
  b+=line('M284 436 Q281 426 286 421 M303 437 Q300 428 305 422','#b56751',2.8);
  b+=path('M256 365 Q270 368 287 359 Q286 372 261 378 Z M253 343 Q265 350 284 344 Q278 357 257 356Z',tabby);
  g+=group(b,`translate(0 430) skewX(${-lean*3.8}) scale(1 ${1+.009*sin(f*.097)}) translate(0 -430)`);
  return g;
}
function collar(f,lean) {
  let a=path('M237 257 Q304 305 381 268 L382 297 Q315 330 237 284 Z','#347e90',ink,3.9)+line('M249 273 Q317 308 377 280','#84cacc',5);
  a+=group(line('M0 -11 V-1','#814933',4)+el(0,8,15,15,'@gold','#8e4738',3.5)+line('M-12 8 H12 M0 13 V22','#9e4d33',2.5)+dot(0,13,3.4,'#954c31')+el(-4,1,4,2.5,'#fff6bf'),mov(325,313,4*sin(f*.13)-lean*4));
  return group(a,mov(lean*10-11,lean*2+7));
}

// Angle about the lower-right foot. The quadratic portion accelerates under
// gravity. The lip touches at f94, then loses energy in two smaller rebounds.
const land=84.35;
function cupPose(f) {
  const angle=tween(f,[[0,0],[75,0],[76,.25],[77,1.4],[78,3],[79,5.6],[80,8.9],[81,12.4],[82,16.1],[83,19.9],[84,23.8],[85,27.8],[86,31.8],[87,35.9],[88,40.1],[89,45.4],[90,51.6],[91,58.6],[92,66.5],[93,75.1],[94,land],[95,81.65],[96,80.1],[97,79.5],[98,80.1],[99,81.65],[100,land],[101,83.52],[102,83.28],[103,83.68],[104,land],[105,land]],true);
  const s=sin(angle*rad), c=cos(angle*rad);
  const slide=tween(f,[[0,0],[75,0],[88,6.5],[94,10],[96,16],[100,20],[105,21],[192,21]],true);
  // Support function of the bottom ellipse, rounded foot and outer rim.
  const y0=435-max(sqrt((37*s)**2+(3*c)**2),44*s-3*c,47*s-11*c,48*s-17*c, sqrt((56.5*s)**2+(12*c)**2)-111*c);
  const x0=579+42*(1-c)+slide;
  return {angle,s,c,x0,y0,tipX:x0-98*c+67*s,tipY:y0-98*s-67*c};
}
function mugSurface() {
  const blue='#305467', handle='M-45 -89 C-103 -118 -105 -26 -45 -36';
  let v=line(handle,blue,23)+line(handle,'#57adbb',15)+line('M-53 -90 C-89 -104 -98 -58 -73 -45','#a3e5da',4.5);
  v+=path(mugBody,'@seaGlass',blue,4.1);
  let deco=path('M-60 -43 Q-17 -26 54 -41 L53 3 H-60Z','#358499','none',0,op(.36));
  deco+=path('M-57 -20 Q0 -4 55 -21 L55 -10 Q0 6 -53 -10 Z','#b4eaed','none',0,op(.5));
  deco+=line('M39 -87 Q39 -77 38 -64 M37 -57 L36 -54','#d3ffeb',5.4,op(.85));
  // A hand-drawn white whale fired into the glaze.
  deco+=path('M-28 -57 C-20 -73 1 -73 10 -60 Q17 -53 23 -57 Q20 -66 30 -71 Q32 -66 29 -62 Q36 -66 39 -62 Q36 -53 26 -53 C20 -35 -9 -33 -22 -42 Q-34 -48 -28 -57 Z','#fff6d9');
  deco+=path('M-25 -46 Q-7 -38 10 -48 Q4 -36 -10 -38 Q-21 -39 -25 -46Z','#ffdfa2');
  deco+=path('M-5 -47 Q0 -47 8 -52 Q10 -42 0 -42Z','#aadfdc');
  deco+=dot(-18,-55,2.3,blue)+el(-23,-50,3.3,1.9,'#ffa083');
  deco+=line('M-11 -75 Q-14 -83 -20 -81 M-8 -75 Q-6 -83 0 -83','#fff5d5',2.8);
  deco+=dot(-10,-86,2,'#fff8dc')+shine(17,-79,6,'#fff9da');
  v+=group(deco,'',clip('mug'));
  v+=el(0,-111,56.5,12.3,'#fff4d7',blue,3.9)+el(0,-111,49.5,7.5,'@inside','#348396',1.6);
  v+=line('M-43 -106 Q-1 -98 42 -106','#fff9e8',3.2);
  return v;
}
const cupArt=mugSurface();
function cup(f,p) {
  const {angle,s,c,x0,y0}=p;
  let m=el(x0+53*s-12,435-2*c,90+25*s,17+s,'@shadow');
  m+=el(x0+56*s,435,48+20*s,6+3*c,'#873f3f','none',1,op(.27-.11*sin(2*angle*rad)));
  m+=group(cupArt,mov(x0,y0,angle));
  if (f>=94 && f<102) {
    const u=(f-94)/8, dist=25*u;
    m+=group(line(`M${760+dist} 425 l14 -7 M${765+dist} 435 l18 1 M${754+dist} 415 l5 -9`,'#fff3b9',4.5), ' ',op(1-u));
  }
  return m;
}
function frontPaw(f,p,lean) {
  const contact = cupPose(88);
  let x,y;
  if(f<75) {
    x=tween(f,[[0,370],[32,370],[44,390],[53,418],[61,430],[67,419],[70,424],[74,443],[75,449]]);
    y=tween(f,[[0,415],[32,415],[44,368],[53,333],[61,336],[67,347],[75,365]]);
  } else if(f<=88) {
    x=p.tipX-32+5*clamp((f-75)/13); y=p.tipY;
  } else {
    x=tween(f,[[88,contact.tipX-27],[90,contact.tipX-19],[93,509],[97,444],[104,417],[110,414],[124,391],[136,370],[192,370]]);
    y=tween(f,[[88,contact.tipY],[90,contact.tipY-2],[94,309],[100,336],[109,330],[123,368],[132,415],[192,415]]);
  }
  let armX=354+lean*11, armY=319+lean*3;
  const reach=clamp((x-370)/130), fr=clamp((415-y)/67);
  const elbowX=mix(armX+4,x-42,reach*.53), elbowY=mix(378,361,fr)-reach*13;
  const d=`M${armX} ${armY} Q${elbowX} ${elbowY} ${x} ${y}`;
  const lift=clamp((415-y)/61);
  let a=el(x-2,433,51,10,'@shadow','none',1,op(.92-lift*.67));
  a+=line(d,ink,54)+line(d,'#f19a46',46);
  const endAngle=Math.atan2(y-elbowY,x-elbowX)/rad;
  const mark=path('M-13 -23 Q-16 -4 -6 7 Q-3 6 -1 -6 Q0 -15 3 -23Z',tabby)+path('M9 -23 Q5 -11 13 -3 Q19 -12 21 -23Z',tabby);
  const ax=armX*.25+elbowX*.5+x*.25, ay=armY*.25+elbowY*.5+y*.25;
  a+=group(mark,mov(ax,ay,Math.atan2(y-armY,x-armX)/rad,.83,1));
  const tipAngle=8-14*fr+6*reach;
  let paw=path('M-25 -4 Q-29 -18 -17 -23 Q-8 -28 -1 -22 Q8 -27 15 -20 Q27 -19 29 -6 C34 10 24 22 5 23 Q-13 25 -23 16 Q-30 10 -25 -4Z','@cheek',ink,4.1);
  const toes=clamp((f-32)/19)*clamp((136-f)/16);
  paw+=line(`M${mix(-6,27,toes)} ${mix(22,-10,toes)} q${mix(-3,-6,toes)} ${mix(-8,-2,toes)} ${mix(2,-11,toes)} ${mix(-12,0,toes)} M${mix(10,28,toes)} ${mix(22,5,toes)} q${mix(-3,-5,toes)} ${mix(-8,-4,toes)} ${mix(2,-11,toes)} ${mix(-12,-3,toes)}`,'#ae6c51',2.7);
  a+=group(paw,mov(x,y,tipAngle));
  return a;
}
function motes(f) {
  let a='';
  const r=rnd(66);
  for(let i=0;i<34;i++){
    const x=r()*960+6*sin(.031*f+i), y=20+(r()*286-18*f/192+286)%286;
    a+=dot(x,y,r()*1.6+.8,'#fffbc8',op(.43+.3*sin(.08*f+i)));
  }
  return a;
}
function render(f) {
  const lean=tween(f,[[0,0],[25,.05],[49,.45],[67,.52],[79,.77],[89,1],[96,.03],[104,.13],[129,.8],[139,.7],[158,0],[174,.05],[192,.21]]);
  const alert=tween(f,[[0,0],[87,0],[95,.94],[101,1],[119,.45],[137,.18],[145,.16],[157,.44],[183,.22],[192,.17]]);
  const p=cupPose(f);
  const a=bgBack+exterior(f)+bgFront+motes(f)+body(f,lean,alert)+collar(f,lean)
    +frontPaw(f,p,lean)+catHead(f,lean,alert)+cup(f,p);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540" stroke-linejoin="round" stroke-linecap="round">${defs}${a}</svg>`;
}
module.exports={render,cupPose};
