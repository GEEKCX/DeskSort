// P1 可读性 / 操作手感回归（正式版 app/）
// 覆盖：首次可读比例兜底、微字号下限、图钉热区与轻提示、全览标签隐藏与全名气泡、
//       分组色点、规则色条、标题栏分组、关于按钮可访问名、无运行时异常。
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const pageUrl = 'E:/My software/桌序/app/index.html';
const profile = join(tmpdir(), 'desksort_p1_prod_' + Date.now());
const port = 9472;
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

await cmd('Page.enable');
await cmd('Runtime.enable');
await sl(3000);

// ── 1. 首次进入默认「全览」：整块可见、不撑长页面、底栏不被预览盖住 ────
check('首次打开默认「全览」', await ev(`document.querySelector('.spacing button[data-fit="focus"]').getAttribute('aria-pressed')==='true'`));
check('预览面板不再被画布撑长', await ev(`(function(){var p=document.querySelector('.preview-panel');return p.scrollHeight<=p.clientHeight+1})()`));
check('预览框止于舞台内，不盖住统计与底栏', await ev(`(function(){var s=document.getElementById('surface'),st=document.querySelector('.strip');var sb=s.getBoundingClientRect(),tb=st.getBoundingClientRect();var hit=document.elementFromPoint(tb.x+tb.width/2,tb.y+tb.height/2);return sb.bottom<=tb.top+0.5&&(hit===st||st.contains(hit));})()`));
check('视图说明写明全览取舍', await ev(`document.getElementById('fitDesc').textContent.indexOf('全览：')===0`));

// ── 2. 说明性文字下限 ─────────────────────────────────────────────────
const small = await ev(`(function(){
  var sels=['.sub-count','.history-count','.history-label','.history-back','.history-clear','.legend-hint','.legend-num','.legend-foot','.pin-note','.about-meta dt','.about-note','.about-foot','.sub-headline'];
  var bad=[];
  sels.forEach(function(s){var e=document.querySelector(s);if(!e)return;var f=parseFloat(getComputedStyle(e).fontSize);if(f<12)bad.push(s+'='+f);});
  return bad;
})()`);
check('说明性文字均 ≥12px', small.length === 0, small.join(', '));
check('分组标签不再低于 10px', await ev(`parseFloat(getComputedStyle(document.querySelector('.zone-chip')).fontSize)>=10`));

// ── 3. 图钉热区 + 一次性提示 ──────────────────────────────────────────
const hot = await ev(`(function(){var p=document.querySelector('.icon .pin'),cs=getComputedStyle(p,'::before');var w=parseFloat(cs.width),h=parseFloat(cs.height);return {w:w,h:h,ok:w>=24&&h>=24}})()`);
check('图钉点击热区扩大到 ≥24×24', hot.ok, JSON.stringify(hot));
check('首次进入显示图钉轻提示', await ev(`!!document.querySelector('.pin-hint.is-on') && !!document.querySelector('.icon.is-pin-hint')`));
const hintBox = await ev(`(function(){var e=document.querySelector('.pin-hint'); if(!e)return null; var b=e.getBoundingClientRect(); return {w:Math.round(b.width),h:Math.round(b.height)}})()`);
check('提示卡片尺寸克制，不遮挡预览', hintBox && hintBox.w < 280 && hintBox.h < 60, JSON.stringify(hintBox));

// ── 4. 规则色条 / 标题栏分组 ──────────────────────────────────────────
check('规则行有 3px 分类色条', await ev(`(function(){var r=document.querySelector('.rule .rule-row'),cs=getComputedStyle(r,'::before');return parseFloat(cs.width)===3})()`));
await ev(`document.querySelector('.rule').classList.add('is-open')`); await sl(120);
check('规则激活时色条显现', await ev(`parseFloat(getComputedStyle(document.querySelector('.rule .rule-row'),'::before').opacity)>0.8`));
await ev(`document.querySelector('.rule').classList.remove('is-open')`);
check('标题栏有主题 / 关于 / 分隔线 / 窗控分组', await ev(`(function(){var kids=[].slice.call(document.querySelector('.titlebar').children);var i=kids.findIndex(function(e){return e.classList.contains('theme-wrap')});var a=kids.findIndex(function(e){return e.id==='aboutBtn'});var s=kids.findIndex(function(e){return e.classList.contains('title-sep')});var w=kids.findIndex(function(e){return e.classList.contains('win-ctrl')});return i>=0&&a>i&&s>a&&w>s})()`));
check('分隔符为 1px 竖线', await ev(`(function(){var e=document.querySelector('.title-sep');var b=e.getBoundingClientRect();return Math.round(b.width)===1&&b.height>=14})()`));
check('关于按钮有可访问名', await ev(`document.getElementById('aboutBtn').getAttribute('aria-label')==='关于桌序'`));

// ── 5. 全览：标签隐藏、色点、全名气泡 ──────────────────────────────────
await ev(`document.querySelector('.spacing button[data-fit="focus"]').click()`); await sl(350);
check('切回全览按钮生效', await ev(`document.querySelector('.spacing button[data-fit="focus"]').getAttribute('aria-pressed')==='true'`));
// 缩到窄视口并重新绘制，让「全览」真的把标签压到阈值以下，验证隐藏与全名气泡
await cmd('Emulation.setDeviceMetricsOverride', { width: 980, height: 760, deviceScaleFactor: 1, mobile: false }); await sl(300);
await ev(`document.querySelector('.spacing button[data-fit="fill"]').click()`); await sl(150);
await ev(`document.querySelector('.spacing button[data-fit="focus"]').click()`); await sl(350);
check('标签过小时隐藏文字', await ev(`document.getElementById('canvas').classList.contains('hide-labels') && getComputedStyle(document.querySelector('.icon-label')).visibility==='hidden'`));
check('分组标签退化为分类色点', await ev(`document.querySelectorAll('.zone-chip.is-dot').length>0`));
await ev(`(function(){var e=document.querySelector('.icon');e.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));})()`); await sl(150);
check('悬停图标显示全名气泡', await ev(`(function(){var t=document.querySelector('.icon-tip'),l=document.querySelector('.icon-label');return !!t&&t.classList.contains('is-on')&&t.textContent===l.textContent})()`));
await ev(`(function(){var e=document.querySelector('.icon');e.dispatchEvent(new MouseEvent('mouseout',{bubbles:true}));})()`); await sl(120);
check('移开后气泡收起', await ev(`!!document.querySelector('.icon-tip') && !document.querySelector('.icon-tip').classList.contains('is-on')`));
await cmd('Emulation.clearDeviceMetricsOverride');

check('无运行时异常', exceptions.length === 0, exceptions.join(' | '));

console.log(`RESULT ${pass}/${pass + fail}`);
ws.close(); ch.kill(); process.exit(fail ? 1 : 0);
