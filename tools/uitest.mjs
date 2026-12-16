// 无头 Chrome 交互冒烟测试（浏览器 + mock.js 模式）：node tools/uitest.mjs
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const appHtml = 'E:/My software/桌序/app/index.html';
const outDir = join(tmpdir(), 'desksort_uitest');
mkdirSync(outDir, { recursive: true });
const profile = join(tmpdir(), 'desksort_chrome_prof_cdp');
const port = 9333;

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
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const mid = ++id;
    pending.set(mid, { resolve, reject });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
}
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error('JS error: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  const file = join(outDir, name + '.png');
  writeFileSync(file, Buffer.from(r.data, 'base64'));
  return file;
}

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1480, height: 930, deviceScaleFactor: 1, mobile: false });
await sleep(1800);

const logs = [];
const state = () => evaluate(`({
  note: document.getElementById('barNote').textContent,
  cta: document.getElementById('ctaBtn').textContent.trim(),
  ctaDisabled: document.getElementById('ctaBtn').disabled,
  undoDisabled: document.getElementById('undoBtn').disabled,
  applied: document.getElementById('app').classList.contains('is-applied'),
  before: document.getElementById('app').classList.contains('view-before'),
  stamp: document.getElementById('stampTime').textContent,
  iconCount: document.querySelectorAll('.icon').length,
  zoneLabels: [...document.querySelectorAll('.zone-chip')].map(e => e.textContent),
  stats: document.getElementById('statsLeft').textContent,
  ruleNames: [...document.querySelectorAll('.rule .rule-name')].map(e => e.textContent),
  firstIcon: (() => { const el = document.querySelector('.icon'); return el ? el.style.transform : null; })(),
  docIcon: (() => { const els = [...document.querySelectorAll('.icon')]; const e = els.find(x => x.dataset.rule === 'doc'); return e ? e.style.transform : null; })()
})`);

const report = {};
report.boot = await state();
report.shot1 = await shot('01_after');

// 整理前
await evaluate(`document.getElementById('tglBefore').click()`);
await sleep(250);
report.before = await state();
report.shot2 = await shot('02_before');

// 回到整理后
await evaluate(`document.getElementById('tglAfter').click()`);
await sleep(200);

// 就按这样整理
await evaluate(`document.getElementById('ctaBtn').click()`);
await sleep(1600);
report.applied = await state();
report.shot3 = await shot('03_applied');

// 改动规则：文档下移一位（触发“顺序有改动”）
await evaluate(`document.querySelector('.rule[data-id="doc"] .down').click()`);
await sleep(300);
report.reordered = await state();

// 撤销
await evaluate(`document.getElementById('undoBtn').click()`);
await sleep(1400);
report.undone = await state();
report.shot4 = await shot('04_undone');

// 再加一条规则（文本与笔记）
await evaluate(`document.getElementById('addBtn').click()`);
await sleep(200);
await evaluate(`document.querySelector('[data-add="note"]').click()`);
await sleep(300);
report.addedRule = await state();

// 场景切换
await evaluate(`document.querySelector('.scene[data-scene="work"]').click()`);
await sleep(300);
report.sceneWork = await state();
report.shot5 = await shot('05_work_scene');

console.log(JSON.stringify(report, null, 2));
ws.close();
chrome.kill();
process.exit(0);
