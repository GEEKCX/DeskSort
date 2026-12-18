// P2 批次回归：印章位置 / 展开区对齐 / 弹层语义 / design token / 空桌面 / 文本选中 / 图例语义 / 字号口径 / 记录日期
// 覆盖 1480×930、1280×720；空桌面用 __mockSetDesktop 构造。
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const pageUrl = 'E:/My software/桌序/app/index.html';
const outDir = 'E:/My software/桌序/tools/out/p2';
mkdirSync(outDir, { recursive: true });
const port = 9581;
const profile = join(tmpdir(), 'desksort_p2_' + Date.now());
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
    } catch (e) { }
    await sl(200);
  }
  throw new Error('page not found');
}
const p = await pg();
const ws = new WebSocket(p.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let seq = 0; const pend = new Map(); const exceptions = [];
ws.addEventListener('message', (m) => {
  const d = JSON.parse(m.data);
  if (d.method === 'Runtime.exceptionThrown') exceptions.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
  if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); }
});
await (async () => { const id = ++seq; ws.send(JSON.stringify({ id, method: 'Runtime.enable' })); await new Promise((r) => pend.set(id, r)); })();
async function cmd(method, params = {}) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return await new Promise((r) => pend.set(id, r));
}
async function ev(x) {
  const r = await cmd('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
  return r.result.result.value;
}
async function shot(name) {
  const r = await cmd('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(outDir, name), Buffer.from(r.result.data, 'base64'));
}
async function viewport(w, h) {
  await cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  await sl(220);
}
async function fresh(empty = false) {
  await ev(`(function(){try{localStorage.clear();localStorage.setItem('desksort.pinHint','1');localStorage.setItem('desksort.onboardDone','1');}catch(e){}return 1})()`);
  await cmd('Page.reload', { ignoreCache: true });
  await sl(1100);
  for (let i = 0; i < 20; i++) {
    const ok = await ev(`(function(){var a=document.getElementById('app');return !!window.__mockInvoke && a && !a.classList.contains('is-busy') && !!document.getElementById('statsLeft').textContent})()`);
    if (ok) break;
    await sl(150);
  }
  if (empty) {
    await ev(`window.__mockSetDesktop({items:[],total:0})`);
    await ev(`document.querySelector('#refresh') ? document.querySelector('#refresh').click() : 0`);
    // 触发重新扫描：点「重新扫描」按钮（statsLeft 内的 refresh）
    await ev(`(function(){var b=document.querySelector('#statsLeft .refresh')||document.querySelector('.refresh');if(b)b.click();return 1})()`);
    await sl(700);
  }
}
const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail != null ? ' | ' + detail : ''));
}

await viewport(1480, 930);
await fresh(false);

// ── P2-1 印章：右下角、小尺寸、不压中央图标 ────────────────────────
await ev(`document.getElementById('ctaBtn').click()`);
await sl(900);
const stamp = await ev(`(function(){
  var a=document.getElementById('app'),s=document.getElementById('stamp'),sv=document.getElementById('surfaceView');
  var sb=s.getBoundingClientRect(),vb=sv.getBoundingClientRect();
  return {applied:a.classList.contains('is-applied'),w:Math.round(sb.width),h:Math.round(sb.height),
    dx:Math.round(vb.right-sb.right),dy:Math.round(vb.bottom-sb.bottom),
    vis:getComputedStyle(s).opacity};
})()`);
check('整理后印章显示且已应用', stamp.applied && parseFloat(stamp.vis) > 0.5, JSON.stringify(stamp));
check('印章收成小钤（宽高均 <70px）', stamp.w < 70 && stamp.h < 70, JSON.stringify(stamp));
check('印章钉在可见区右下角', stamp.dx >= 0 && stamp.dx < 40 && stamp.dy >= 0 && stamp.dy < 40, JSON.stringify(stamp));
check('印章不压画布中心图标', await ev(`(function(){var s=document.getElementById('stamp').getBoundingClientRect();var sv=document.getElementById('surfaceView').getBoundingClientRect();return !(s.left<sv.left+sv.width/2&&s.right>sv.left+sv.width/2&&s.top<sv.top+sv.height/2&&s.bottom>sv.top+sv.height/2)})()`));
await shot('stamp_applied.png');

// ── P2-2 展开区：浅底 inset 面板，与规则名列对齐 ────────────────────
await ev(`(function(){var r=document.querySelector('.rule-toggle');if(r)r.click();})()`);
await sl(200);
const extra = await ev(`(function(){
  var e=document.querySelector('.rule.is-open .rule-extra');if(!e)return null;
  var row=document.querySelector('.rule.is-open .rule-row');
  var es=getComputedStyle(e);
  return {x:Math.round(e.getBoundingClientRect().left),rowX:Math.round(row.getBoundingClientRect().left),
    border:es.borderTopWidth,bg:es.backgroundColor};
})()`);
check('展开区存在且为独立面板', extra && parseFloat(extra.border) >= 0.5, JSON.stringify(extra));
check('展开区与规则行左对齐（差≤6px）', extra && Math.abs(extra.x - extra.rowX) <= 6, JSON.stringify(extra));
await shot('rule_extra_inset.png');

// ── P2-3 弹层：标题行 + 0 命中次要色 ────────────────────────────────
await ev(`document.getElementById('addBtn').click()`);
await sl(200);
const head = await ev(`(function(){var h=document.querySelector('.pop-head');return h?h.textContent.trim():null})()`);
check('弹层有明确标题行', /再加一条规则/.test(head || ''), head);
const zeroTag = await ev(`(function(){var t=document.querySelector('.pop-opt .tag');if(!t)return null;return {cls:t.className,color:getComputedStyle(t).color,txt:t.textContent}})()`);
check('0 命中用次要色（is-zero）', zeroTag && /is-zero/.test(zeroTag.cls), JSON.stringify(zeroTag));
await shot('pop_head_zero.png');
await ev(`(function(){document.body.click();})()`);
await sl(120);

// ── P2-4 token：投影/层级用 var，滚动条统一 thin ─────────────────────
const tok = await ev(`(function(){
  function rule(sel){var e=document.querySelector(sel);if(!e)return null;var cs=getComputedStyle(e);return {z:cs.zIndex,sh:cs.boxShadow,sb:cs.scrollbarWidth}}
  return {pop:rule('.pop'),about:rule('.about-card'),surface:rule('.surface-view'),rules:rule('.rules-panel')};
})()`);
check('层级 token 生效（pop z=30）', tok.pop && tok.pop.z === '30', JSON.stringify(tok.pop));
check('投影 token 生效（非 none）', tok.about && tok.about.sh && tok.about.sh !== 'none', JSON.stringify(tok.about));
check('滚动条统一 thin', tok.surface && tok.surface.sb === 'thin' && tok.rules && tok.rules.sb === 'thin', JSON.stringify(tok));

// ── P2-6 正文可选中 ─────────────────────────────────────────────────
const sel = await ev(`(function(){
  var app=getComputedStyle(document.getElementById('app')).userSelect;
  var sub=getComputedStyle(document.querySelector('.rules-sub')).userSelect;
  var btn=getComputedStyle(document.getElementById('addBtn')).userSelect;
  return {app:app,sub:sub,btn:btn};
})()`);
check('应用容器不再全局禁选', sel.app !== 'none', JSON.stringify(sel));
check('正文可选中', sel.sub !== 'none', JSON.stringify(sel));
check('按钮仍禁选', sel.btn === 'none', JSON.stringify(sel));

// ── P2-7 图例：list/listitem，单一 Tab 停靠，方向键移动 ──────────────
const legend = await ev(`(function(){
  var box=document.getElementById('legendRows'),rows=[].slice.call(box.querySelectorAll('.legend-row'));
  return {role:box.getAttribute('role'),rowRole:rows[0].getAttribute('role'),
    stops:rows.filter(function(r){return r.tabIndex===0}).length,n:rows.length};
})()`);
check('图例为 list/listitem', legend.role === 'list' && legend.rowRole === 'listitem', JSON.stringify(legend));
check('图例仅 1 个 Tab 停靠点', legend.stops === 1 && legend.n > 1, JSON.stringify(legend));
await ev(`document.querySelector('.legend-row').focus()`);
await sl(100);
check('图例聚焦联动高亮', await ev(`document.getElementById('canvas').classList.contains('focusing')`));
await ev(`(function(){var r=document.querySelector('.legend-row');r.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));})()`);
await sl(100);
check('方向键移动停靠点', await ev(`(function(){var rows=[].slice.call(document.querySelectorAll('.legend-row'));return rows[1].tabIndex===0&&rows.filter(function(r){return r.tabIndex===0}).length===1})()`));

// ── P2-8 字号口径：无 12px 字面量（源码层由 theme-test 覆盖），DOM 计算值为 12px ──
const fs = await ev(`(function(){return {
  about:parseFloat(getComputedStyle(document.querySelector('.about-id h2 span')).fontSize),
  step:parseFloat(getComputedStyle(document.querySelector('.about-steps li'),'::before').fontSize)
}})()`);
check('关于页副标与序号均 12px', fs.about === 12 && fs.step === 12, JSON.stringify(fs));

// ── P2-9 记录行日期去重 ──────────────────────────────────────────────
const hist = await ev(`(function(){var r=document.querySelector('.history-row');if(!r)return null;return {time:r.querySelector('.history-time').textContent,seal:r.querySelector('.history-seal').textContent,title:r.getAttribute('title')}})()`);
check('记录行时间不含日期', hist && !/\d+\.\d+/.test(hist.time), JSON.stringify(hist));
check('印章仍显示日期', hist && /\d+\.\d+/.test(hist.seal), JSON.stringify(hist));
check('完整日期保留在 title', hist && /\d+\.\d+/.test(hist.title || ''), JSON.stringify(hist));

// ── P2-5 空桌面（1480 与 1280 各看一次）─────────────────────────────
await fresh(true);
const empty = await ev(`(function(){return {
  cta:document.getElementById('ctaBtn').textContent,
  disabled:document.getElementById('ctaBtn').disabled,
  third:document.getElementById('onboardThird').textContent,
  foot:document.getElementById('legendFoot').textContent,
  icons:document.querySelectorAll('.icon').length
}})()`);
check('空桌面：CTA 禁用', empty.disabled && empty.icons === 0, JSON.stringify(empty));
check('空桌面：上手条不再引导点整理', !/点「就按这样整理」/.test(empty.third), empty.third);
check('空桌面：图例脚注不显示 0 列 0 行', !/0 列|1 行/.test(empty.foot), empty.foot);
await shot('empty_1480.png');
await viewport(1280, 720);
await sl(200);
await shot('empty_1280.png');

// ── 无异常 ───────────────────────────────────────────────────────────
check('无运行时异常', exceptions.length === 0, exceptions.slice(0, 2).join(' | '));

const pass = checks.filter((c) => c.ok).length;
console.log(`\n${pass}/${checks.length} passed`);
ws.close(); ch.kill();
process.exit(pass === checks.length ? 0 : 1);
