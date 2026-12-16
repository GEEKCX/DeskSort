// 局部放大截图（开发辅助）：node tools/zoom.mjs [输出名] [x y w h scale] [要点击的选择器...]
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const appHtml = 'E:/My software/桌序/app/index.html';
const outDir = join(tmpdir(), 'desksort_uitest');
mkdirSync(outDir, { recursive: true });
const profile = join(tmpdir(), 'desksort_chrome_prof_zoom');
const port = 9334;

const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`,
  '--window-size=1480,930', '--force-device-scale-factor=1',
  pathToFileURL(appHtml).href,
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getPage() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
      if (page) return page;
    } catch { /* retry */ }
    await sleep(250);
  }
  throw new Error('devtools page not found');
}
const page = await getPage();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id); pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
  }
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const mid = ++id; pending.set(mid, { resolve, reject });
  ws.send(JSON.stringify({ id: mid, method, params }));
});
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error('JS error: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
};
await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1480, height: 930, deviceScaleFactor: 1, mobile: false });
await sleep(1800);

const clicks = process.argv.slice(4);
for (const sel of clicks) { await evaluate(`document.querySelector(${JSON.stringify(sel)}).click()`); await sleep(500); }

const viewport = await evaluate(`JSON.stringify({w: innerWidth, h: innerHeight, dpr: devicePixelRatio, scrollH: document.documentElement.scrollHeight, bodyH: document.body.scrollHeight, surf: (()=>{const s=document.getElementById('surface').getBoundingClientRect();const c=document.getElementById('canvas').getBoundingClientRect();return {surface:[s.x,s.y,s.width,s.height],canvas:[c.x,c.y,c.width,c.height]};})(), panel: (()=>{const p=document.querySelector('.preview-panel');return {clientH:p.clientHeight, scrollH:p.scrollHeight};})(), rules: (()=>{const p=document.querySelector('.rules-panel');return {clientH:p.clientHeight, scrollH:p.scrollHeight};})()})`);
console.log('viewport', viewport);

const name = process.argv[2] || 'zoom';
const box = (process.argv[3] || '0 0 1480 930 1').split(' ').map(Number);
const r = await send('Page.captureScreenshot', { format: 'png', clip: { x: box[0], y: box[1], width: box[2], height: box[3], scale: box[4] || 1 } });
const file = join(outDir, name + '.png');
writeFileSync(file, Buffer.from(r.data, 'base64'));
console.log('saved', file);
ws.close(); chrome.kill(); process.exit(0);
