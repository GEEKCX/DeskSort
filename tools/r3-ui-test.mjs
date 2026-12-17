// R3 回归：图钉脉冲有限次、焦点样式统一、点击热区 ≥24px、
// 视图取舍说明随尺度切换，两套主题无运行时异常。
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const pageUrl = 'E:/My software/桌序/app/index.html';
const profile = join(tmpdir(), 'desksort_r3_prod_' + Date.now());
const port = 9487;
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
function cmd(method, params = {}) { return new Promise((r) => { const id = ++n; pend.set(id, r); ws.send(JSON.stringify({ id, method, params })); }); }
async function ev(x) {
  const r = await cmd('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
  return r.result?.result?.value;
}
let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) pass++; else fail++;
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && detail !== '' ? ' :: ' + detail : ''));
}

await cmd('Page.enable'); await cmd('Runtime.enable'); await sl(2800);

// ── 图钉脉冲 ───────────────────────────────────────────────────
check('图钉提示脉冲为有限次数（非 infinite）', await ev(`(function(){
  var rules=[].slice.call(document.styleSheets).reduce(function(a,s){try{return a.concat([].slice.call(s.cssRules))}catch(e){return a}},[]);
  var hit=rules.filter(function(r){return r.selectorText && r.selectorText.indexOf('is-pin-hint .pin')>=0})[0];
  return !!hit && /animation/.test(hit.style.cssText) && !/infinite/.test(hit.style.cssText);
})()`));
check('减少动态效果下关闭动效', await ev(`(function(){
  var rules=[].slice.call(document.styleSheets).reduce(function(a,s){try{return a.concat([].slice.call(s.cssRules))}catch(e){return a}},[]);
  return rules.some(function(r){return r.conditionText && /prefers-reduced-motion/.test(r.conditionText)});
})()`));

// ── 焦点样式 ───────────────────────────────────────────────────
check('按钮焦点为统一 2px 朱砂 outline + 2px offset', await ev(`(function(){
  var r=document.createElement('button'); r.id='__probeBtn'; document.body.appendChild(r); r.focus();
  var s=getComputedStyle(r); var out=s.outlineColor, w=s.outlineWidth, o=s.outlineOffset;
  r.remove(); return w==='2px' && o==='2px' && /191, 58, 27|226, 104, 68/.test(out);
})()`));
check('摘要与输入框共用同一焦点规则', await ev(`(function(){
  var rules=[].slice.call(document.styleSheets).reduce(function(a,s){try{return a.concat([].slice.call(s.cssRules))}catch(e){return a}},[]);
  return rules.some(function(r){return r.selectorText && /summary:focus-visible/.test(r.selectorText) && /input:focus-visible/.test(r.selectorText)});
})()`));
check('主题选项不再使用 inset 焦点环', await ev(`(function(){
  var rules=[].slice.call(document.styleSheets).reduce(function(a,s){try{return a.concat([].slice.call(s.cssRules))}catch(e){return a}},[]);
  return !rules.some(function(r){return r.selectorText && /theme-opt:focus-visible/.test(r.selectorText) && /inset/.test(r.style.cssText)});
})()`));

// ── 点击热区 ───────────────────────────────────────────────────
await ev(`document.querySelector('.rule .rule-toggle').click()`); await sl(260);
await ev(`document.getElementById('aboutBtn').click()`); await sl(260);
const hot = await ev(`(function(){
  var out={};
  function hit(sel){var e=document.querySelector(sel);if(!e)return null;var b=e.getBoundingClientRect();var p=getComputedStyle(e,'::before');var ex=p&&p.content!=='none'?Math.abs(parseFloat(p.top)||0):0;return {w:Math.round(b.width),h:Math.round(b.height),wEff:Math.round(Math.max(b.width,b.width+ex*2)),hEff:Math.round(Math.max(b.height,b.height+ex*2))};}
  ['.spacing button','.sub-btns .mini','.history-head','.seg button','.about-fold>summary','.switch','.pin','.about-close'].forEach(function(s){out[s]=hit(s)});
  document.getElementById('aboutClose').click();
  return out;
})()`);
await sl(160);
Object.entries(hot).forEach(([sel, v]) => check(`热区 ${sel} ≥24px`, v && v.wEff >= 24 && v.hEff >= 24, JSON.stringify(v)));

// ── 视图取舍说明 ───────────────────────────────────────────────
// 两种尺度都点一遍，逐一核对说明与按钮状态匹配（不假设初始 fit）
await ev(`document.querySelector('[data-fit="focus"]').click()`); await sl(260);
const descFocus = await ev(`document.getElementById('fitDesc').textContent`);
const onFocus = await ev(`document.querySelector('[data-fit="focus"]').getAttribute('aria-pressed')`);
check('全览态说明与按钮一致', /全览/.test(descFocus) && /一眼看全/.test(descFocus) && onFocus === 'true', descFocus);
await ev(`document.querySelector('[data-fit="fill"]').click()`); await sl(260);
const descFill = await ev(`document.getElementById('fitDesc').textContent`);
const onFill = await ev(`document.querySelector('[data-fit="fill"]').getAttribute('aria-pressed')`);
check('放大态说明与按钮一致且已变化', /放大/.test(descFill) && /滚动/.test(descFill) && descFill !== descFocus && onFill === 'true', descFill);

check('运行期间没有未捕获的脚本异常', exceptions.length === 0, exceptions.join(' | '));

console.log(`\n==== ${pass} passed, ${fail} failed ====`);
ws.close(); ch.kill();
process.exit(fail ? 1 : 0);
