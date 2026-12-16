// 细分排序行为检查（开发辅助）：node tools/subtest.mjs
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const appHtml = 'E:/My software/桌序/app/index.html';
const profile = join(tmpdir(), 'desksort_chrome_prof_sub');
const port = 9336;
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

const flow = async () => ev(`(() => {
  const icons = [...document.querySelectorAll('.icon')].map(el => { const r = el.getBoundingClientRect(); const lab = el.querySelector('.icon-label').textContent; return { n: lab, x: r.x, y: r.y }; });
  const cols = {};
  icons.forEach(i => { const k = Math.round(i.x); cols[k] = cols[k] || []; cols[k].push(i); });
  return Object.keys(cols).map(Number).sort((a,b)=>a-b).map(k => cols[k].sort((a,b)=>a.y-b.y).map(i => i.n));
})()`);
const subs = async () => ev(`(() => {
  const r = document.querySelector('.rule.is-open');
  if (!r) return null;
  return { rule: r.dataset.id, tip: (r.querySelector('.sub-tip')||{}).textContent || '',
    rows: [...r.querySelectorAll('.sub-row')].map(x => x.querySelector('.sub-name').textContent + '×' + x.querySelector('.sub-count').textContent),
    order: [...r.querySelectorAll('.sub-row')].map(x => x.querySelector('.sub-name').textContent),
    sw: r.querySelector('.sub-sw') ? r.querySelector('.sub-sw').getAttribute('aria-checked') : null };
})()`);
const click = async (sel) => { await ev(`document.querySelector(${JSON.stringify(sel)}).click()`); await sleep(650); };

console.log('初始各列顺序（前 2 列）:', JSON.stringify((await flow()).slice(0, 2)));
await click('.rule[data-id="folder"] .rule-toggle');
console.log('展开 文件夹:', JSON.stringify(await subs()));
await click('.rule[data-id="folder"] .sub-row:nth-child(1) .sub-down');
console.log('下移第 1 段后:', JSON.stringify(await subs()));
console.log('列顺序（前 2 列）:', JSON.stringify((await flow()).slice(0, 2)));
await click('.rule[data-id="folder"] .sub-row:nth-child(2) .sub-up');
console.log('再上移恢复后:', JSON.stringify(await subs()));
await click('.rule[data-id="folder"] .sub-sw');
console.log('关闭细分:', JSON.stringify(await subs()));
console.log('列顺序（前 1 列）:', JSON.stringify((await flow()).slice(0, 1)));
await click('.rule[data-id="doc"] .rule-toggle');
console.log('展开 文档:', JSON.stringify(await subs()));
console.log('列顺序（第 2-3 列）:', JSON.stringify((await flow()).slice(1, 3)));
ws.close(); chrome.kill(); process.exit(0);
