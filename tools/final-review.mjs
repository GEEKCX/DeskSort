// 交付前走查：默认态 / 图钉态 / 放大模式 / 关于页 截图
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const appHtml = 'E:/My software/桌序/app/index.html';
const outDir = 'E:/My software/桌序/tools/out';
const profile = join(tmpdir(), 'desksort_final_review');
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  `--user-data-dir=${profile}`, '--remote-debugging-port=9401',
  '--window-size=1480,930', '--force-device-scale-factor=1',
  pathToFileURL(appHtml).href,
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getPage() {
  for (let i = 0; i < 80; i++) {
    try {
      const list = await (await fetch('http://127.0.0.1:9401/json/list')).json();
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
async function shot(name) {
  const r = await cmd('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const fs = await import('node:fs');
  fs.writeFileSync(join(outDir, name), Buffer.from(r.result.data, 'base64'));
  console.log('saved', name);
}
await sleep(1500);
// 清掉上次遗留配置
await evalJs(`localStorage.removeItem('desksort.mock.config')`);
await cmd('Page.reload', { ignoreCache: true });
await sleep(1500);

await shot('final_01_default.png');
// 固定两个图标
await evalJs(`(function(){var p=document.querySelectorAll('.icon .pin');p[1].click();p[3].click();})()`);
await sleep(400);
await shot('final_02_pinned.png');
// 放大模式
await evalJs(`document.querySelector('.spacing button[data-fit="fill"]').click()`);
await sleep(500);
await shot('final_03_fill.png');
// 关于页
await evalJs(`document.getElementById('aboutBtn').click()`);
await sleep(300);
await shot('final_04_about.png');

ws.close(); chrome.kill();
console.log('done');
