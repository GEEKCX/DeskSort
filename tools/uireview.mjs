// UI 审查：无头 Chrome + mock 数据，抓取当前 UI 的关键状态
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const appHtml = 'E:/My software/桌序/app/index.html';
const outDir = 'E:/My software/桌序/tools/out';
mkdirSync(outDir, { recursive: true });
const profile = join(tmpdir(), 'desksort_uireview_prof');
const port = 9355;

const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`,
  '--window-size=1480,930', '--force-device-scale-factor=2',
  pathToFileURL(appHtml).href,
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getPage() {
  for (let i = 0; i < 80; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
      if (page) return page;
    } catch { /* retry */ }
    await sleep(250);
  }
  throw new Error('chrome page not ready');
}
const page = await getPage();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
  }
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const mid = ++id;
  pending.set(mid, { resolve, reject });
  ws.send(JSON.stringify({ id: mid, method, params }));
});
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error('JS error: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const file = join(outDir, name + '.png');
  writeFileSync(file, Buffer.from(r.data, 'base64'));
  console.log('shot', file);
}

await send('Emulation.setDeviceMetricsOverride', { width: 1480, height: 930, deviceScaleFactor: 1, mobile: false });
await sleep(900);
await shot('review_01_default');

// 展开一条规则看细节
await evaluate(`document.querySelectorAll('.rule-toggle')[1]?.click()`);
await sleep(500);
await shot('review_02_expanded');

// 关于页
await evaluate(`document.querySelector('#aboutBtn')?.click()`);
await sleep(400);
await shot('review_03_about');

chrome.kill();
process.exit(0);
