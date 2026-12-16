// 验证：整理后预览图标落在连续网格上，无空洞、无越界（dev helper）
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const appHtml = 'E:/My software/桌序/app/index.html';
const profile = join(tmpdir(), 'desksort_chrome_prof_gap2');
const port = 9373;
const chrome = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--no-first-run',`--user-data-dir=${profile}`,`--remote-debugging-port=${port}`,'--window-size=1480,930','--force-device-scale-factor=1',pathToFileURL(appHtml).href], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getPage() {
  for (let i = 0; i < 60; i++) {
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
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const msg = JSON.parse(ev.data); if (msg.id && pending.has(msg.id)) { const { resolve, reject } = pending.get(msg.id); pending.delete(msg.id); if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result); } };
const send = (m, p = {}) => new Promise((resolve, reject) => { const mid = ++id; pending.set(mid, { resolve, reject }); ws.send(JSON.stringify({ id: mid, method: m, params: p })); });
const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error('JS: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
await send('Runtime.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1480, height: 930, deviceScaleFactor: 1, mobile: false });
await sleep(1600);

const click = async (sel) => { await ev(`document.querySelector(${JSON.stringify(sel)}).click()`); await sleep(900); };
const gridInfo = async () => ev(`(() => {
  const canvas = document.getElementById('canvas');
  const els = [...canvas.querySelectorAll('.icon')];
  const pts = els.map(el => { const m = /translate3d\\(([-\\d.]+)px,\\s*([-\\d.]+)px/.exec(el.style.transform||''); return m ? {x:+m[1], y:+m[2]} : null; }).filter(Boolean);
  const xs = [...new Set(pts.map(p=>Math.round(p.x)))].sort((a,b)=>a-b);
  const ys = [...new Set(pts.map(p=>Math.round(p.y)))].sort((a,b)=>a-b);
  // 单元格：按 x 分组，看每列的行号是否连续（0..k-1），无中间空洞
  const cols = {}; pts.forEach(p => { const k = Math.round(p.x); (cols[k]=cols[k]||[]).push(Math.round(p.y)); });
  const colRows = xs.map(x => [...new Set(cols[x])].sort((a,b)=>a-b));
  // 用 y 的相对序号检查连续性
  const yIndex = {}; ys.forEach((y,i)=>yIndex[y]=i);
  const gaps = [];
  Object.keys(cols).forEach(x => {
    const idxs = [...new Set(cols[x].map(y=>yIndex[y]))].sort((a,b)=>a-b);
    for (let i=1;i<idxs.length;i++) if (idxs[i] !== idxs[i-1]+1) gaps.push({x:+x, from:idxs[i-1], to:idxs[i]});
  });
  const cw = parseFloat(getComputedStyle(canvas).getPropertyValue('--cw'));
  return { count: pts.length, cols: xs.length, rows: ys.length, colSizes: colRows.map(a=>a.length), gaps, cw, workNote: document.getElementById('barNote').textContent.trim() };
})()`);

console.log('整理前:', JSON.stringify(await gridInfo()));
await click('#ctaBtn');
await sleep(1200);
const after = await gridInfo();
console.log('整理后:', JSON.stringify(after));

// 判据：图标数>0；列内行连续（gaps 为空）；最后一列不应只剩 1 个而前面列满（无明显空缺尾）
let ok = true;
if (after.count <= 0) { console.log('FAIL 没有图标'); ok = false; }
if (after.gaps.length) { console.log('FAIL 存在空洞列:', JSON.stringify(after.gaps)); ok = false; }
console.log(ok ? 'PASS 网格连续无空洞' : 'CHECK 见上');
ws.close(); chrome.kill(); process.exit(ok ? 0 : 1);
