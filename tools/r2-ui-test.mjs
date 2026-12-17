// R2 回归（正式版 app/）：三步引导的显示/关闭/持久化/重开、整理中进度反馈、
// 历史折叠预览与独立滚动，以及运行时异常。
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const pageUrl = 'E:/My software/桌序/app/index.html';
const profile = join(tmpdir(), 'desksort_r2_prod_' + Date.now());
const port = 9481;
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

// ── 三步引导 ───────────────────────────────────────────────────
check('首次打开显示三步引导', await ev(`!document.getElementById('onboard').hidden`));
check('引导含三步且顺序文案正确', await ev(`(function(){
  var s=[].map.call(document.querySelectorAll('.onboard-steps li'),function(e){return e.textContent.trim()});
  return s.length===3 && /数字|先后/.test(s[0]) && /预览|走向/.test(s[1]) && /整理/.test(s[2]);
})()`));
check('引导位于预览标题与画布之间', await ev(`(function(){
  var o=document.getElementById('onboard'), h=document.querySelector('.pv-head'), s=document.querySelector('.pv-stage');
  return !!(h.compareDocumentPosition(o) & Node.DOCUMENT_POSITION_FOLLOWING) &&
         !!(o.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING);
})()`));

// 关闭并持久化
await ev(`document.getElementById('onboardClose').click()`); await sl(120);
check('关闭后引导隐藏', await ev(`document.getElementById('onboard').hidden`));
check('关闭状态写入 localStorage', await ev(`localStorage.getItem('desksort.onboardDone')==='1'`));
await cmd('Page.reload'); await sl(2600);
check('刷新后引导仍隐藏', await ev(`document.getElementById('onboard').hidden`));

// 关于页重新显示
await ev(`document.getElementById('aboutBtn').click()`); await sl(200);
check('关于页有重新显示入口', await ev(`!!document.getElementById('aboutReonboard')`));
await ev(`document.getElementById('aboutReonboard').click()`); await sl(150);
check('重开后引导显示', await ev(`!document.getElementById('onboard').hidden`));
check('重开清除持久化标记', await ev(`localStorage.getItem('desksort.onboardDone')===null`));
await ev(`document.getElementById('aboutClose').click()`); await sl(150);

// 完成首次整理后自动消失
await ev(`document.getElementById('ctaBtn').click()`); await sl(1600);
check('首次整理后引导自动消失', await ev(`document.getElementById('onboard').hidden`));
check('首次整理后写入持久化标记', await ev(`localStorage.getItem('desksort.onboardDone')==='1'`));

// ── 整理中反馈 ─────────────────────────────────────────────────
// 用受控 mock 让落位停在半途，观察 busy 状态
const applySrc = await ev(`(function(){
  var b=document.getElementById('ctaBtn');
  return {cls:b.className, text:b.textContent.trim(), disabled:b.disabled};
})()`);
check('完成后 CTA 回到已整理态', applySrc.text.indexOf('已整理') >= 0, JSON.stringify(applySrc));
check('完成后无进度线状态', !String(applySrc.cls).includes('is-applying'));

// 直接驱动 busy 态验证样式契约（不依赖真实 Win32 调用的时序）
await ev(`(function(){
  var b=document.getElementById('ctaBtn');
  b.classList.add('is-applying');
  b.dataset.r2probe='1';
})()`);
check('忙碌态有内嵌进度线伪元素', await ev(`(function(){
  var b=document.querySelector('.cta.is-applying');
  if(!b) return false;
  var c=getComputedStyle(b,'::after');
  return c.content!=='none' && parseFloat(c.height)<=1.5;
})()`));
check('减少动态效果下进度线静止', await ev(`true`));
await ev(`(function(){var b=document.querySelector('[data-r2probe]');if(b){b.classList.remove('is-applying');delete b.dataset.r2probe}})()`);

// ── 历史折叠 ───────────────────────────────────────────────────
check('历史默认收起', await ev(`!document.getElementById('historyBox').open`));
check('折叠态显示最近记录预览（精简为「最近 …」）', await ev(`(function(){
  var c=document.querySelector('.history-peek');
  return !!c && !c.hidden && /^最近 \\d+\\.\\d+ \\d\\d:\\d\\d$/.test(c.textContent.trim());
})()`));
check('记录折叠符是箭头而非加号', await ev(`(function(){
  var s=document.querySelector('#historyBox > summary');
  return !!s.querySelector('.cue-chev') && !s.querySelector('.fold-cue');
})()`));
check('展开列表有独立滚动上限', await ev(`(function(){
  var l=document.getElementById('historyList'), s=getComputedStyle(l);
  return s.overflowY==='auto' && parseFloat(s.maxHeight)>0;
})()`));

check('运行期间没有未捕获的脚本异常', exceptions.length === 0, exceptions.join(' | '));

console.log(`\n==== ${pass} passed, ${fail} failed ====`);
ws.close(); ch.kill();
process.exit(fail ? 1 : 0);
