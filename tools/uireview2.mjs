// UI 审查 2：验证整理前真实比例、图例联动、双模式切换
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const appHtml = 'E:/My software/桌序/app/index.html';
const outDir = 'E:/My software/桌序/tools/out';
mkdirSync(outDir, { recursive: true });
const profile = join(tmpdir(), 'desksort_uireview_prof2');
const port = 9367;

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
  writeFileSync(join(outDir, name + '.png'), Buffer.from(r.data, 'base64'));
  console.log('shot', name);
}

await send('Emulation.setDeviceMetricsOverride', { width: 1480, height: 930, deviceScaleFactor: 1, mobile: false });
await sleep(900);
await shot('review_04_after');

const report = {};
report.afterCanvas = await evaluate(`(() => {
  const c = document.getElementById('canvas');
  return {w: c.clientWidth, h: Math.round(parseFloat(c.style.height)), full: document.getElementById('surface').clientWidth};
})()`);

await evaluate(`document.getElementById('tglBefore').click()`);
await sleep(600);
await shot('review_05_before');
report.beforeCanvas = await evaluate(`(() => {
  const c = document.getElementById('canvas');
  return {w: c.clientWidth, h: Math.round(parseFloat(c.style.height))};
})()`);

await evaluate(`document.getElementById('tglAfter').click()`);
await sleep(500);
await evaluate(`(() => {
  const row = document.querySelector('.legend-row[data-rule="folder"]');
  row && row.dispatchEvent(new MouseEvent('mouseenter', {bubbles:false}));
})()`);
await sleep(300);
await shot('review_06_legend_hover');
report.hoverHi = await evaluate(`(() => ({
  icons: document.querySelectorAll('.icon.is-hi').length,
  bands: document.querySelectorAll('.band.is-hi').length,
  legends: document.querySelectorAll('.legend-row.is-hi').length,
  peerRules: document.querySelectorAll('.rule.is-peer').length
}))()`);

report.legendRows = await evaluate(`document.querySelectorAll('.legend-row').length`);
console.log(JSON.stringify(report, null, 2));
chrome.kill();
process.exit(0);
