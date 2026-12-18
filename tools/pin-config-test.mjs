// 图钉固定 + 配置持久化 + 图例键盘可达 + 预览尺度 + 焦点陷阱 回归
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const appHtml = 'E:/My software/桌序/app/index.html';
const profile = join(tmpdir(), 'desksort_pin_prof');
const port = 9397;
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`,
  '--window-size=1480,930', '--force-device-scale-factor=1',
  pathToFileURL(appHtml).href,
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getPage() {
  for (let i = 0; i < 80; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
      if (page) return page;
    } catch {}
    await sleep(250);
  }
  throw new Error('devtools page not found');
}
const page = await getPage();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let seq = 0;
const pending = new Map();
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
});
function cmd(method, params = {}) {
  return new Promise((resolve) => { const id = ++seq; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
}
async function evalJs(expression) {
  const r = await cmd('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.text);
  return r.result?.result?.value;
}
await sleep(1400);

const checks = [];
function check(name, pass, detail) { checks.push({ name, pass, detail }); console.log((pass ? 'PASS ' : 'FAIL ') + name + (detail ? ' :: ' + detail : '')); }

// 1. 每个图标都有图钉按钮，默认 aria-pressed=false
const pinInfo = await evalJs(`(function(){var p=document.querySelectorAll('.icon .pin');return {n:p.length,pressed:[].slice.call(p).filter(function(b){return b.getAttribute('aria-pressed')==='true';}).length};})()`);
check('图标都有图钉按钮且默认未固定', pinInfo.n >= 30 && pinInfo.pressed === 0, JSON.stringify(pinInfo));

// 2. 点击图钉 → 图标进入固定态，统计条与图例同步
await evalJs(`document.querySelector('.icon .pin').click()`);
await sleep(300);
const afterPin = await evalJs(`(function(){return {
  pressed: document.querySelector('.icon.is-pinned .pin')?.getAttribute('aria-pressed'),
  stats: document.getElementById('statsLeft').textContent,
  foot: document.getElementById('legendFoot').textContent
};})()`);
check('点击图钉后图标固定', afterPin.pressed === 'true', JSON.stringify(afterPin));
check('固定数量进入统计条', /1 个已固定/.test(afterPin.stats), afterPin.stats);
check('固定数量进入图例脚注', /1<\/b> 个已固定/.test(await evalJs(`document.getElementById('legendFoot').innerHTML`)) || /1 个已固定/.test(afterPin.foot), afterPin.foot);

// 3. 固定项写入配置（mock localStorage）
const savedCfg = await evalJs(`JSON.parse(localStorage.getItem('desksort.mock.config')||'null')`);
check('固定项已落盘配置', savedCfg && savedCfg.pinned && savedCfg.pinned.length === 1, JSON.stringify(savedCfg && savedCfg.pinned));

// 4. 图例区单一 Tab 停靠（roving listitem），聚焦触发高亮，方向键组内移动（P2-7）
await evalJs(`(function(){var r=document.querySelector('.legend-row');r.focus();})()`);
await sleep(120);
check('图例区为 list / listitem 且仅一个停靠点', await evalJs(`(function(){var box=document.getElementById('legendRows'),rows=[].slice.call(box.querySelectorAll('.legend-row'));return box.getAttribute('role')==='list'&&rows.every(function(r){return r.getAttribute('role')==='listitem'})&&rows.filter(function(r){return r.tabIndex===0}).length===1;})()`), '');
check('图例聚焦触发联动高亮', await evalJs(`document.getElementById('canvas').classList.contains('focusing')`), '');
await evalJs(`(function(){var r=document.querySelector('.legend-row');r.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));})()`);
await sleep(80);
check('方向键在组内移动停靠点', await evalJs(`(function(){var rows=[].slice.call(document.querySelectorAll('.legend-row'));return rows.filter(function(r){return r.tabIndex===0}).length===1&&rows[1].tabIndex===0;})()`), '');

// 5. 视图尺度切换：放大模式铺满宽度
await evalJs(`document.querySelector('.spacing button[data-fit="fill"]').click()`);
await sleep(250);
check('放大模式已激活', await evalJs(`(function(){var b=document.querySelector('.spacing button[data-fit="fill"]');return b.getAttribute('aria-pressed')==='true'&&document.getElementById('canvas').classList.contains('fit-fill');})()`), '');
check('放大模式已落盘', await evalJs(`JSON.parse(localStorage.getItem('desksort.mock.config')||'{}').fit==='fill'`), '');

// 6. 松开图钉 → 固定态与统计清空
await evalJs(`document.querySelector('.icon.is-pinned .pin').click()`);
await sleep(300);
check('松开图钉后恢复参与整理', await evalJs(`document.querySelectorAll('.icon.is-pinned').length===0 && !/已固定/.test(document.getElementById('statsLeft').textContent)`), '');

// 7. 关于弹层焦点陷阱：Tab 从最后一项回到第一项
await evalJs(`document.getElementById('aboutBtn').click()`);
await sleep(120);
const trap = await evalJs(`(function(){
  var card=document.getElementById('aboutCard');
  var f=[].slice.call(card.querySelectorAll('button,summary,[href],[tabindex]:not([tabindex="-1"])')).filter(function(el){return !el.disabled&&el.offsetParent!==null;});
  f[f.length-1].focus();
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true}));
  return {first:f[0].tagName,active:document.activeElement.tagName,wrapped:document.activeElement===f[0]};
})()`);
check('关于弹层焦点循环', trap.wrapped, JSON.stringify(trap));

ws.close(); chrome.kill();
const ok = checks.every(c => c.pass);
console.log('\n' + (ok ? 'ALL PASS' : 'SOME FAILED'));
process.exit(ok ? 0 : 1);
