// 抓取空态 / 溢出态 / 整理后印章 三张效果稿
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const appHtml = 'E:/My software/桌序/app/index.html';
const outDir = 'E:/My software/桌序/tools/out';
const profile = join(tmpdir(), 'desksort_uxshot_prof');
const port = 9395;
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
  return r.result?.result?.value;
}
async function shot(name) {
  const r = await cmd('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(join(outDir, name), Buffer.from(r.result.data, 'base64'));
  console.log('shot ' + name);
}
await sleep(1400);

// 空态：注入空桌面
await evalJs(`window.__mockSetDesktop({items:[],total:0})`);
await evalJs(`document.getElementById('refreshBtn')?.click()`);
await sleep(700);
await shot('review_07_empty.png');

// 恢复桌面
await evalJs(`window.__mockSetDesktop({items:window.__MOCK_SCAN__.items,total:35})`);
await evalJs(`document.getElementById('refreshBtn')?.click()`);
await sleep(700);

// 溢出态：把网格容量压到极小（1列×1行），35 个图标放不下
await evalJs(`window.__mockSetDesktop({grid:{cw:93,ch:125,ox:0,oy:5,cols:1,rows:1}})`);
await evalJs(`document.getElementById('refreshBtn')?.click()`);
await sleep(700);
await shot('review_08_overflow.png');

ws.close(); chrome.kill();
process.exit(0);
