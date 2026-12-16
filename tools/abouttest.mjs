// 关于页行为检查（开发辅助）：node tools/abouttest.mjs [窗口宽] [窗口高]
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const W = +(process.argv[2] || 1480), H = +(process.argv[3] || 930);
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const appHtml = 'E:/My software/桌序/app/index.html';
const profile = join(tmpdir(), 'desksort_chrome_prof_about');
const port = 9338;
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`,
  `--window-size=${W},${H}`, '--force-device-scale-factor=1',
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
const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error('JS: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
};
await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
await sleep(1700);

const snap = () => ev(`(() => {
  const mask = document.getElementById('aboutMask');
  const card = document.getElementById('aboutCard');
  const body = card.querySelector('.about-body');
  const r = card.getBoundingClientRect();
  return {
    hidden: mask.hidden, expanded: document.getElementById('aboutBtn').getAttribute('aria-expanded'),
    focus: document.activeElement && document.activeElement.id,
    card: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
    fitsViewport: r.x >= 0 && r.y >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5,
    bodyScroll: body.scrollHeight > body.clientHeight + 1,
    text: card.innerText.replace(/\\s+/g, ' ').trim(),
  };
})()`);
const key = (k) => ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true }))`);

console.log('初始:', JSON.stringify({ ...(await snap()), text: undefined }));
await ev(`document.getElementById('aboutBtn').focus()`);
await ev(`document.getElementById('aboutBtn').click()`);
await sleep(350);
let s = await snap();
console.log('打开:', JSON.stringify({ hidden: s.hidden, expanded: s.expanded, focus: s.focus, card: s.card, fits: s.fitsViewport, bodyScroll: s.bodyScroll }));
console.log('含字段:', ['桌序（DeskSort）', 'tony·黄', 'v0.1.1', '软件简介', '软件使用说明'].map((k) => k + '=' + s.text.includes(k)).join(' '));

await key('Escape'); await sleep(200);
s = await snap();
console.log('Esc 关闭:', JSON.stringify({ hidden: s.hidden, expanded: s.expanded, focus: s.focus }));

await ev(`document.getElementById('aboutBtn').click()`); await sleep(300);
await ev(`document.getElementById('aboutMask').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`); await sleep(200);
s = await snap();
console.log('点遮罩关闭:', JSON.stringify({ hidden: s.hidden }));

await ev(`document.getElementById('aboutBtn').click()`); await sleep(300);
await ev(`document.getElementById('aboutCard').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`); await sleep(200);
s = await snap();
console.log('点卡片不关:', JSON.stringify({ hidden: s.hidden }));
await ev(`document.getElementById('aboutClose').click()`); await sleep(200);
s = await snap();
console.log('点关闭按钮:', JSON.stringify({ hidden: s.hidden, expanded: s.expanded, focus: s.focus }));

ws.close(); chrome.kill(); process.exit(0);
