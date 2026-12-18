// 严格 UI 审计：多尺寸 / 多状态走查 + 布局指标采集
// 输出：tools/out/audit/*.png 与 metrics.json
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeFileSync, mkdirSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const pageUrl = 'E:/My software/桌序/app/index.html';
const outDir = 'E:/My software/桌序/tools/out/audit';
mkdirSync(outDir, { recursive: true });
const port = 9533;
const profile = join(tmpdir(), 'desksort_audit_' + Date.now());
const ch = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  '--force-color-profile=srgb', `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`,
  '--window-size=1480,930', '--force-device-scale-factor=1', pathToFileURL(pageUrl).href], { stdio: 'ignore' });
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
async function shot(name, clip) {
  const params = { format: 'png' };
  if (clip) params.clip = { x: clip.x, y: clip.y, width: clip.width, height: clip.height, scale: 1 };
  const r = await cmd('Page.captureScreenshot', params);
  writeFileSync(join(outDir, name), Buffer.from(r.result.data, 'base64'));
  console.log('saved', name);
}
async function viewport(w, h) {
  await cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  await sl(200);
}
async function fresh(opts = {}) {
  await ev(`(function(){try{localStorage.clear();localStorage.setItem('desksort.pinHint','1');${opts.onboard === false ? "localStorage.setItem('desksort.onboardDone','1');" : ''}${opts.theme ? `localStorage.setItem('desksort.themeMode','${opts.theme}');localStorage.setItem('desksort.mock.config',JSON.stringify({theme:'${opts.theme}'}));` : ''}}catch(e){}return 1})()`);
  await cmd('Page.reload', { ignoreCache: true });
  await sl(1500);
  // 清掉首次打开时可能残留的状态提示，保持干净
  await ev(`(function(){window.__desksortOnboard && 0; return 1})()`);
}

await cmd('Page.enable'); await cmd('Runtime.enable');
await viewport(1480, 930);

// ── 1. 默认态（含引导）──────────────────────────────────────────
await fresh();
await shot('01_default_1480.png');

// 布局指标
const metrics = await ev(`(function(){
  function q(s){return document.querySelector(s)}
  function r(el){if(!el)return null;var b=el.getBoundingClientRect();return {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1),right:+b.right.toFixed(1),bottom:+b.bottom.toFixed(1)}}
  // 热区不足 24 的交互元素
  var small=[];
  document.querySelectorAll('button,summary,[role="button"],a').forEach(function(el){
    var b=el.getBoundingClientRect(); if(b.width<=0||b.height<=0)return;
    var cs=getComputedStyle(el); if(cs.visibility==='hidden'||cs.display==='none')return;
    var pseudo=getComputedStyle(el,'::before');
    var pw=parseFloat(pseudo.width)||0, ph=parseFloat(pseudo.height)||0;
    var efw=Math.max(b.width,pw), efh=Math.max(b.height,ph);
    if(efw<24||efh<24) small.push({t:(el.textContent||'').trim().slice(0,14)||el.getAttribute('aria-label')||el.id,cls:(el.className||'').toString().slice(0,30),w:+b.width.toFixed(1),h:+b.height.toFixed(1),fs:cs.fontSize});
  });
  // 横向溢出
  var overflowX = document.documentElement.scrollWidth - innerWidth;
  // 被截断的文本（scrollWidth > clientWidth 且有省略号）
  var clipped=[];
  document.querySelectorAll('.rule-cap,.rule-name,.legend-name,.history-peek,.bar-note,.pv-sub,.rules-sub,.section-label,.onboard-steps li,.strip,.cta,.undo,.rule-count').forEach(function(el){
    if(el.scrollWidth>el.clientWidth+1){clipped.push({cls:(el.className||'').toString().slice(0,30),t:(el.textContent||'').trim().slice(0,24),sw:el.scrollWidth,cw:el.clientWidth})}
  });
  // 关键块尺寸
  return {
    viewport:[innerWidth,innerHeight],
    rulesPanel:r(q('.rules-panel')),
    previewPanel:r(q('.preview-panel')),
    surface:r(q('.surface')),
    legend:r(q('.legend')),
    actionbar:r(q('.actionbar')),
    cta:r(q('#ctaBtn')),
    titlebar:r(q('.titlebar')),
    overflowX:overflowX,
    smallTargets:small,
    clipped:clipped,
    bodyFont:getComputedStyle(document.body).fontSize,
    rulesSubFont:getComputedStyle(q('.rules-sub')).fontSize,
    // 左栏滚动量
    rulesScroll: (function(){var e=q('.rules-panel');return {sh:e.scrollHeight, ch:e.clientHeight}})(),
    pvScroll: (function(){var e=q('.preview-panel');return {sh:e.scrollHeight, ch:e.clientHeight}})()
  };
})()`);
writeFileSync(join(outDir, 'metrics_default.json'), JSON.stringify(metrics, null, 2));
console.log('metrics', JSON.stringify(metrics).slice(0, 1800));

// ── 2. 展开一条规则 ─────────────────────────────────────────────
await ev(`document.querySelector('.rule [data-toggle], .rule-toggle').click()`);
await sl(300);
await shot('02_rule_open.png');

// ── 3. 自建规则弹层 ─────────────────────────────────────────────
await ev(`document.getElementById('addBtn').click()`);
await sl(300);
await shot('03_add_pop.png');
await ev(`document.getElementById('addBtn').click()`);
await sl(150);

// ── 4. 主题菜单 ─────────────────────────────────────────────────
await ev(`document.getElementById('themeBtn').click()`);
await sl(320);
await shot('04_theme_menu.png');
await ev(`document.getElementById('themeBtn').click()`);
await sl(150);

// ── 5. 关于（简介 + 使用说明展开）──────────────────────────────
await ev(`document.getElementById('aboutBtn').click()`);
await sl(350);
await shot('05_about.png');
await ev(`document.getElementById('aboutGuide').open = true`);
await sl(250);
await ev(`(function(){var b=document.querySelector('.about-body');b.scrollTop=b.scrollHeight;return 1})()`);
await sl(200);
await shot('06_about_guide.png');
// 关掉
await ev(`document.getElementById('aboutClose').click()`);
await sl(200);

// ── 6. 整理：应用 + 已整理态 + 放大 ─────────────────────────────
await ev(`document.getElementById('ctaBtn').click()`);
await sl(1400);
await shot('07_applied.png');
await ev(`document.querySelector('[data-fit="fill"]').click()`);
await sl(700);
await shot('08_applied_fill.png');
// 历史记录展开
await ev(`(function(){var b=document.getElementById('historyBox'); b.open=true; b.scrollIntoView({block:'center'}); return 1})()`);
await sl(300);
await shot('09_history_open.png');
await ev(`(function(){var b=document.querySelector('.history-row [data-back]'); if(b) b.click(); return 1})()`);
await sl(300);
await shot('10_history_confirm.png');

// ── 7. 「整理前」视图 ───────────────────────────────────────────
await ev(`(function(){document.querySelector('.history-row [data-back]'); return 1})()`);
await ev(`document.getElementById('tglBefore').click()`);
await sl(600);
await shot('11_before_view.png');
await ev(`document.getElementById('tglAfter').click()`);
await sl(400);

// ── 8. 小窗口 1280×800 与 1024×720（最小窗口之下）──────────────
await viewport(1280, 800);
await sl(300);
await shot('12_1280x800.png');
const m1280 = await ev(`(function(){var e=document.querySelector('.rules-panel');var p=document.querySelector('.preview-panel');var s=document.querySelector('.surface');var ab=document.querySelector('.actionbar');return {vp:[innerWidth,innerHeight],rulesScroll:[e.scrollHeight,e.clientHeight],pvScroll:[p.scrollHeight,p.clientHeight],surface:s.getBoundingClientRect().height,actionbarTop:ab.getBoundingClientRect().top,overflowX:document.documentElement.scrollWidth-innerWidth}})()`);
console.log('1280', JSON.stringify(m1280));
await viewport(1024, 720);
await sl(300);
await shot('13_1024x720.png');
const m1024 = await ev(`(function(){var e=document.querySelector('.rules-panel');var p=document.querySelector('.preview-panel');var body=document.querySelector('.body');return {vp:[innerWidth,innerHeight],cols:getComputedStyle(body).gridTemplateColumns,overflowX:document.documentElement.scrollWidth-innerWidth,overflowY:document.documentElement.scrollHeight-innerHeight}})()`);
console.log('1024', JSON.stringify(m1024));
await viewport(1480, 930);

// ── 9. 键盘 Tab 顺序采样 ───────────────────────────────────────
await fresh();
const tabOrder = await ev(`(function(){
  var list=[]; var el=document.body;
  for(var i=0;i<40;i++){
    var ev=new KeyboardEvent('keydown',{key:'Tab',code:'Tab',keyCode:9,which:9,bubbles:true});
    // Chromium 无法脚本触发原生 Tab，改用 DOM 顺序可聚焦元素
    break;
  }
  var f=Array.from(document.querySelectorAll('button,summary,input,[tabindex]')).filter(function(e){return !e.disabled && e.tabIndex>=0 && e.offsetParent!==null});
  return f.map(function(e){var r=e.getBoundingClientRect();return {t:(e.textContent||'').trim().slice(0,12)||e.getAttribute('aria-label'),id:e.id,cls:(e.className||'').toString().slice(0,24),x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}});
})()`);
writeFileSync(join(outDir, 'tab_order.json'), JSON.stringify(tabOrder, null, 2));
console.log('focusables', tabOrder.length);

// ── 10. 关于页对话框焦点陷阱检查 ────────────────────────────────
await ev(`document.getElementById('aboutBtn').focus(); document.getElementById('aboutBtn').click()`);
await sl(350);
const dlg = await ev(`(function(){
  var a=document.activeElement;
  var card=document.getElementById('aboutCard');
  var hidden=[].slice.call(document.querySelectorAll('#app button, #app summary')).filter(function(e){
    var b=e.getBoundingClientRect();
    var top=document.elementFromPoint(Math.min(innerWidth-1,Math.max(0,b.left+b.width/2)), Math.min(innerHeight-1,Math.max(0,b.top+b.height/2)));
    return top && !card.contains(top) && !e.closest('.about-mask');
  }).length;
  return {active: a.id||a.className||a.tagName, inCard: card.contains(a), appFocusableCovered: hidden};
})()`);
console.log('dialog', JSON.stringify(dlg));
await ev(`document.getElementById('aboutClose').click()`);

console.log('exceptions', exceptions.length ? exceptions.join('\n') : 'none');
ws.close(); ch.kill();
process.exit(0);
