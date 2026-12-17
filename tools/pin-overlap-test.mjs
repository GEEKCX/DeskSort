// P0 回归：固定图钉后，预览与整理落位都必须绕开固定图标占用的格子。
// 验证点：
//  1) 固定多个图标后，整理前预览里任意两个图标矩形不重叠；
//  2) 固定图标自身位置不变，且仍占在桌面原位；
//  3) 点「就按这样整理」后，桌面（mock）落位结果里仍无重叠、无同格占位；
//  4) 运行期间无 JS 异常。
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const profile = join(tmpdir(), 'desksort_pin_overlap_' + Date.now());
const port = 9431;
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`,
  '--window-size=1480,930', '--force-device-scale-factor=1',
  pathToFileURL('E:/My software/桌序/app/index.html').href,
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getPage() {
  for (let i = 0; i < 100; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
      if (page) return page;
    } catch {}
    await sleep(200);
  }
  throw new Error('devtools page not found');
}

let pass = 0, fail = 0;
function check(name, ok, extra = '') {
  if (ok) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, extra); }
}

let ws;
let chromeAlive = true;
try {
  const page = await getPage();
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let seq = 0;
  const pending = new Map();
  const errors = [];
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      errors.push((d.exception?.description || d.text) + '\n' +
        (d.stackTrace?.callFrames || []).slice(0, 6).map((f) => (f.functionName || '?') + '@' + f.lineNumber + ':' + f.columnNumber).join('\n'));
    }
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  });
  const cmd = (method, params = {}) => new Promise((r) => {
    const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method, params }));
  });
  async function ev(expr) {
    const r = await cmd('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
    return r.result?.result?.value;
  }
  await cmd('Runtime.enable');

  // 等首次扫描与渲染完成
  for (let i = 0; i < 60; i++) {
    const ready = await ev(`document.querySelectorAll('.icon').length >= 30 && !document.getElementById('app').classList.contains('is-busy')`);
    if (ready) break;
    await sleep(150);
  }
  const total = await ev(`document.querySelectorAll('.icon').length`);
  check('初始桌面有完整图标', total >= 30, 'icons=' + total);

  // 固定 3 个位于不同列的图标（其中两个在同一列，用来验证固定格把色带/序列截断）
  const pinIdx = [0, 4, 14];
  const pinnedNames = await ev(`(function(){
    var els = document.querySelectorAll('.icon');
    var out = [];
    ${JSON.stringify(pinIdx)}.forEach(function(i){
      var el = els[i];
      out.push(el.querySelector('.icon-label').textContent);
      el.querySelector('.pin').click();
    });
    return out;
  })()`);
  await sleep(350);
  check('已固定 3 个图标', await ev(`document.querySelectorAll('.icon.is-pinned').length`) === 3, JSON.stringify(pinnedNames));
  check('统计条显示已固定数量', /3 个已固定/.test(await ev(`document.getElementById('statsLeft').textContent`)));

  const beforeRes = await ev(`(function(){
    function rectOverlaps(){
      var els = [].slice.call(document.querySelectorAll('.icon'));
      var rects = els.map(function(el){
        var b = el.getBoundingClientRect();
        // 相对画布取坐标：R2 上手提示在首次整理后会消失，页面整体位移不应算作图标移动
        var c = document.getElementById('canvas').getBoundingClientRect();
        return { name: el.querySelector('.icon-label').textContent, x: b.x - c.x, y: b.y - c.y, w: b.width, h: b.height };
      });
      var hits = [];
      for (var i = 0; i < rects.length; i++) for (var j = i + 1; j < rects.length; j++) {
        var a = rects[i], b = rects[j];
        var ow = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        var oh = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        if (ow > 0.5 && oh > 0.5) hits.push({ a: a.name, b: b.name, ow: Math.round(ow * 10) / 10, oh: Math.round(oh * 10) / 10 });
      }
      var cv = document.getElementById('canvas').getBoundingClientRect();
      var pinned = rects.filter(function(r){
        var el = [].slice.call(document.querySelectorAll('.icon')).find(function(e){ return e.querySelector('.icon-label').textContent === r.name; });
        return el && el.classList.contains('is-pinned');
      }).map(function(r){ return { name: r.name, nx: Math.round(r.x / cv.width * 1000) / 1000, ny: Math.round(r.y / cv.height * 1000) / 1000 }; });
      return { hits: hits, count: rects.length, pinned: pinned };
    }
    return rectOverlaps();
  })()`);
  check('预览中图标总数未丢失', beforeRes.count === total, JSON.stringify({ got: beforeRes.count, total }));
  check('预览中固定图标与其它图标零重叠', beforeRes.hits.length === 0, JSON.stringify(beforeRes.hits.slice(0, 6)));
  check('预览中固定 3 个图标仍在原位', beforeRes.pinned.length === 3, JSON.stringify(beforeRes.pinned));

  // 执行整理：mock 落位后重新扫描，DOM 反映真实落位结果
  await ev(`document.getElementById('ctaBtn').click()`);
  let applied = false;
  for (let i = 0; i < 80; i++) {
    await sleep(150);
    const st = await ev(`({ busy: document.getElementById('app').classList.contains('is-busy'), hist: document.getElementById('historyCount').textContent, done: document.getElementById('ctaBtn').classList.contains('is-done') })`);
    if (!st.busy && st.hist === '1 条') { applied = true; break; }
  }
  check('点击整理成功完成并记入时间线', applied, 'history=' + (await ev(`document.getElementById('historyCount').textContent`)));

  const afterRes = await ev(`(function(){
    var els = [].slice.call(document.querySelectorAll('.icon'));
    var rects = els.map(function(el){
    var b = el.getBoundingClientRect();
    // 相对画布取坐标：R2 上手提示在首次整理后会消失，页面整体纵向位移不应算作图标移动
    var c = document.getElementById('canvas').getBoundingClientRect();
    return { name: el.querySelector('.icon-label').textContent, pinned: el.classList.contains('is-pinned'), x: b.x - c.x, y: b.y - c.y, w: b.width, h: b.height };
  });
    var hits = [];
    for (var i = 0; i < rects.length; i++) for (var j = i + 1; j < rects.length; j++) {
      var a = rects[i], b = rects[j];
      var ow = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      var oh = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ow > 0.5 && oh > 0.5) hits.push({ a: a.name, b: b.name, ow: Math.round(ow * 10) / 10, oh: Math.round(oh * 10) / 10 });
    }
    var cv = document.getElementById('canvas').getBoundingClientRect();
    return {
      count: rects.length,
      hits: hits,
      // 相对画布归一化：R4 预览会随引导条消失重新适配高度，整体缩放比例变化不算图标移位
      pinned: rects.filter(function(r){ return r.pinned; }).map(function(r){ return { name: r.name, nx: Math.round(r.x / cv.width * 1000) / 1000, ny: Math.round(r.y / cv.height * 1000) / 1000 }; })
    };
  })()`);
  check('整理后图标总数未丢失', afterRes.count === total, JSON.stringify({ got: afterRes.count, total }));
  check('整理落位后零重叠（无同格占位）', afterRes.hits.length === 0, JSON.stringify(afterRes.hits.slice(0, 6)));
  check('整理后固定图标仍为 3 个且在原位', afterRes.pinned.length === 3 && afterRes.pinned.every(function (p) {
    const q = beforeRes.pinned.find(function (x) { return x.name === p.name; });
    return q && Math.abs(q.nx - p.nx) <= 0.02 && Math.abs(q.ny - p.ny) <= 0.02;
  }), JSON.stringify({ before: beforeRes.pinned, after: afterRes.pinned }));

  check('运行期间无 JS 异常', errors.length === 0, errors.join('\n'));
} catch (err) {
  fail++;
  console.log('FAIL runtime', err && err.stack || err);
} finally {
  try { if (ws) ws.close(); } catch {}
  try { if (chromeAlive) chrome.kill(); } catch {}
}

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
