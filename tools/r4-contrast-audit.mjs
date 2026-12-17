// R4 · 双主题对比度与字号复测
// 对真实渲染后的每个可见文本节点，按「前景 + 透明度 + 祖先背景色」合成后计算对比度，
// 阈值：常规文字 4.5、大字（≥24px 或 ≥18.67px 粗体）3.0；说明性文字字号 ≥12px（预览画布内除外）。
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const pageUrl = 'E:/My software/桌序/app/index.html';
const port = 9486;
const profile = join(tmpdir(), 'desksort_contrast_' + Date.now());
const ch = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, '--window-size=1480,930',
  '--force-device-scale-factor=1', pathToFileURL(pageUrl).href], { stdio: 'ignore' });
const sl = (ms) => new Promise((r) => setTimeout(r, ms));
async function pg() {
  for (let i = 0; i < 80; i++) {
    try {
      const l = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const p = l.find((t) => t.type === 'page' && t.url.includes('index.html'));
      if (p) return p;
    } catch {}
    await sl(250);
  }
  throw new Error('page not found');
}
const p = await pg();
const ws = new WebSocket(p.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let n = 0; const pend = new Map(); const exceptions = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.method === 'Runtime.exceptionThrown') exceptions.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
});
const cmd = (method, params = {}) => new Promise((r) => { const id = ++n; pend.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
async function ev(x) {
  const r = await cmd('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
  return r.result?.result?.value;
}
await cmd('Page.enable'); await cmd('Runtime.enable'); await sl(2200);

const AUDIT = `(function audit(){
  function parseColor(s){
    s=(s||'').trim();
    var m=s.match(/^#([0-9a-f]{3,8})$/i);
    if(m){var h=m[1]; if(h.length===3)h=h.split('').map(function(c){return c+c}).join('');
      if(h.length===6)h+='ff';
      return [parseInt(h.slice(0,2),16),parseInt(h.slice(2,4),16),parseInt(h.slice(4,6),16),parseInt(h.slice(6,8),16)/255];}
    m=s.match(/^rgba?\\(([^)]+)\\)$/i);
    if(m){var t=m[1].split(/[\\s,\\/]+/).filter(Boolean).map(Number);
      return [t[0],t[1],t[2],t.length>3?t[3]:1];}
    m=s.match(/^color\\(srgb\\s+([^)]+)\\)$/i);
    if(m){var u=m[1].split(/[\\s\\/]+/).filter(Boolean).map(Number);
      return [u[0]*255,u[1]*255,u[2]*255,u.length>3?u[3]:1];}
    return [0,0,0,1];
  }
  function over(fg,bg){var a=fg[3];return [fg[0]*a+bg[0]*(1-a),fg[1]*a+bg[1]*(1-a),fg[2]*a+bg[2]*(1-a)];}
  function lum(c){var v=c.map(function(x){x=Math.max(0,Math.min(255,x))/255;return x<=0.04045?x/12.92:Math.pow((x+0.055)/1.055,2.4);});return 0.2126*v[0]+0.7152*v[1]+0.0722*v[2];}
  function ratio(a,b){var l1=lum(a),l2=lum(b);if(l1<l2){var t=l1;l1=l2;l2=t}return (l1+0.05)/(l2+0.05);}
  function bgOf(el){
    var list=[]; var cur=el;
    var pressedBtn=el.closest && el.closest('.toggle button[aria-pressed="true"]');
    if(pressedBtn){ var th=pressedBtn.closest('.toggle').querySelector('.thumb'); if(th){ var tc=parseColor(getComputedStyle(th).backgroundColor); if(tc[3]>0.001) list.push(tc); } }
    while(cur){ var cs=getComputedStyle(cur); var c=parseColor(cs.backgroundColor);
      if(c[3]>0.001) list.push(c); cur=cur.parentElement; }
    var base=[255,255,255];
    for(var i=list.length-1;i>=0;i--) base=over(list[i],base);
    return base;
  }
  function opacOf(el){ var o=1; var cur=el; while(cur){ o*=parseFloat(getComputedStyle(cur).opacity)||1; cur=cur.parentElement;} return o; }
  var skipSel='script,style,noscript,option,svg,template';
  var walker=document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: function(node){
      if(!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      var el=node.parentElement; if(!el) return NodeFilter.FILTER_REJECT;
      if(el.closest(skipSel)) return NodeFilter.FILTER_REJECT;
      if(el.closest('[aria-hidden="true"]')) return NodeFilter.FILTER_REJECT;
      if(el.closest('.stamp')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  var out={checked:0, disabled:0, below:[], small:[], min:99, minWhat:'', bgImage:[]};
  var node;
  while((node=walker.nextNode())){
    var el=node.parentElement; var cs=getComputedStyle(el);
    if(cs.display==='none'||cs.visibility==='hidden') continue;
    var rng=document.createRange(); rng.selectNodeContents(node);
    var rects=[].slice.call(rng.getClientRects()).filter(function(r){return r.width>0.5&&r.height>0.5});
    if(!rects.length) continue;
    var rect=null;
    for(var j=0;j<rects.length;j++){var r=rects[j]; if(r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth){rect=r;break;}}
    if(!rect) continue;
    var cx=Math.min(innerWidth-1,Math.max(0,rect.left+rect.width/2)), cy=Math.min(innerHeight-1,Math.max(0,rect.top+rect.height/2));
    var top=document.elementFromPoint(cx,cy);
    if(!top) continue;
    if(!(top===el||el.contains(top)||top.contains(el))) continue;
    var fs=parseFloat(cs.fontSize); var fw=parseInt(cs.fontWeight,10)||400;
    var fg=parseColor(cs.color); var op=opacOf(el);
    var isDisabled=!!el.closest('button[disabled],input[disabled],[aria-disabled="true"]');
    var bg=bgOf(el);
    var fgC=over([fg[0],fg[1],fg[2],fg[3]*op], bg);
    var cr=ratio(fgC,bg);
    var txt=node.nodeValue.trim().replace(/\\s+/g,' ').slice(0,28);
    var inCanvas=!!el.closest('#canvas');
    var large=fs>=24||(fs>=18.66&&fw>=700);
    var need=large?3:4.5;
    if(isDisabled){ out.disabled=(out.disabled||0)+1; continue; }
    out.checked++;
    if(cr<out.min){out.min=cr;out.minWhat=txt+' @ '+fs+'px';}
    if(cr<need-0.005){
      out.below.push({t:txt,cr:Math.round(cr*100)/100,fs:fs,fw:fw,fg:cs.color,bg:'rgb('+bg.map(Math.round).join(',')+')',cls:(el.className&&String(el.className).slice(0,40))||el.tagName,inCanvas:inCanvas});
    }
    if(fs<11.99&&!inCanvas){
      out.small.push({t:txt,fs:fs,cls:(el.className&&String(el.className).slice(0,40))||el.tagName});
    }
    if(getComputedStyle(el).backgroundImage!=='none' && el.closest('#canvas')===null && false){}
  }
  return out;
})()`;

async function setTheme(theme) {
  await ev(`(function(){
    try{
      localStorage.clear();
      localStorage.setItem('desksort.themeMode','${theme}');
      var cfg={}; try{cfg=JSON.parse(localStorage.getItem('desksort.mock.config')||'{}')}catch(e){}
      cfg.theme='${theme}';
      localStorage.setItem('desksort.mock.config',JSON.stringify(cfg));
    }catch(e){}
    return 1;
  })()`);
  await cmd('Page.reload', { ignoreCache: true });
  await sl(2400);
}
async function audit(label, theme) {
  const res = await ev(AUDIT);
  const okCount = res.checked - res.below.length;
  console.log(`[${theme}/${label}] 检查 ${res.checked} 个文本节点（禁用豁免 ${res.disabled}）· 最低 ${res.min.toFixed(2)}（${res.minWhat}）· 不达标 ${res.below.length} · 小字 ${res.small.length}`);
  if (res.below.length) console.log('  低于阈值:', JSON.stringify(res.below.slice(0, 20), null, 1));
  if (res.small.length) console.log('  小于 12px:', JSON.stringify(res.small.slice(0, 12), null, 1));
  return res;
}

let totalChecked = 0; const bad = []; const smalls = []; let globalMin = 99, globalMinWhat = '';
for (const theme of ['pine', 'lamp', 'gallant']) {
  await setTheme(theme);
  const states = [];
  // 1. 初始（三步引导可见、全览）
  states.push(['初始', await audit('初始', theme)]);
  // 2. 已整理 · 全览
  await ev(`document.getElementById('ctaBtn').click()`); await sl(1500);
  states.push(['已整理·全览', await audit('已整理·全览', theme)]);
  // 3. 已整理 · 放大
  await ev(`document.querySelector('[data-fit="fill"]').click()`); await sl(700);
  states.push(['已整理·放大', await audit('已整理·放大', theme)]);
  // 4. 整理记录展开 + 规则展开
  await ev(`(function(){var h=document.getElementById('historyBox'); if(!h.open) h.querySelector('summary').click(); var r=document.querySelector('.rule-toggle'); if(r && r.getAttribute('aria-expanded')==='false') r.click(); return 1;})()`); await sl(500);
  states.push(['记录与规则展开', await audit('记录与规则展开', theme)]);
  // 5. 主题菜单
  await ev(`document.getElementById('themeBtn').click()`); await sl(300);
  states.push(['主题菜单', await audit('主题菜单', theme)]);
  await ev(`document.getElementById('themeBtn').click()`); await sl(200);
  // 6. 关于页（说明展开）
  await ev(`document.getElementById('aboutBtn').click()`); await sl(450);
  await ev(`(function(){var g=document.getElementById('aboutGuide'); if(g && !g.open) g.querySelector('summary').click(); return 1;})()`); await sl(300);
  states.push(['关于页', await audit('关于页', theme)]);
  await ev(`document.getElementById('aboutClose').click()`); await sl(300);
  for (const [name, res] of states) {
    totalChecked += res.checked;
    if (res.min < globalMin) { globalMin = res.min; globalMinWhat = theme + '/' + name + ' · ' + res.minWhat; }
    res.below.forEach((b) => bad.push({ theme, state: name, ...b }));
    res.small.forEach((s) => smalls.push({ theme, state: name, ...s }));
  }
}
console.log('─'.repeat(60));
console.log(`合计检查 ${totalChecked} 个文本节点 · 全局最低对比度 ${globalMin.toFixed(2)}（${globalMinWhat}）`);
if (bad.length) { console.log('不达标：', JSON.stringify(bad, null, 1)); } else console.log('对比度：全部达到 WCAG AA（4.5 / 大字 3.0）');
if (smalls.length) { console.log('小字（<12px，画布外）：', JSON.stringify(smalls.slice(0, 20), null, 1)); } else console.log('字号：说明性文字全部 ≥12px');
console.log('脚本异常:', exceptions.length ? exceptions.slice(0, 3) : '无');
ws.close(); ch.kill();
process.exit(bad.length || exceptions.length || smalls.length ? 1 : 0);
