// 桌面缩放 / 分辨率变化与网格容量检查（开发辅助）：node tools/scaletest.mjs
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const appHtml = 'E:/My software/桌序/app/index.html';
const profile = join(tmpdir(), 'desksort_chrome_prof_scale');
const port = 9339;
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
const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error('JS: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
};
await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1480, height: 930, deviceScaleFactor: 1, mobile: false });
await sleep(1800);

const snap = () => ev(`(() => {
  const c = document.getElementById('canvas').getBoundingClientRect();
  const tiles = [...document.querySelectorAll('.icon .tile')].map(t => t.getBoundingClientRect());
  const iconEls = [...document.querySelectorAll('.icon')];
  const labs = iconEls.map(e => e.querySelector('.icon-label').getBoundingClientRect());
  const out = tiles.filter(t => t.left < c.left - 0.5 || t.right > c.right + 0.5 || t.top < c.top - 0.5 || t.bottom > c.bottom + 0.5).length;
  const outLab = labs.filter(t => t.left < c.left - 0.5 || t.right > c.right + 0.5 || t.top < c.top - 0.5 || t.bottom > c.bottom + 0.5).length;
  const cols = new Set([...tiles].map(t => Math.round(t.left)));
  const block = document.querySelector('.desk-block');
  const br = block ? block.getBoundingClientRect() : null;
  const cta = document.getElementById('ctaBtn');
  return {
    note: document.getElementById('barNote').textContent,
    cta: cta.textContent, ctaDisabled: cta.disabled,
    icons: iconEls.length, tileCols: cols.size,
    outTiles: out, outLabels: outLab,
    canvasH: Math.round(c.height),
    blockInCanvas: br ? (br.left >= c.left - 0.5 && br.right <= c.right + 0.5 && br.top >= c.top - 0.5 && br.bottom <= c.bottom + 0.5) : null,
  };
})()`);
const setDesktop = (patch) => ev(`window.__mockSetDesktop(${JSON.stringify(patch)})`);
const show = (label, s) => console.log(label.padEnd(26), JSON.stringify(s));

let s = await snap();
show('初始', { note: s.note, cta: s.cta, dis: s.ctaDisabled, icons: s.icons, cols: s.tileCols, outT: s.outTiles, outL: s.outLabels, block: s.blockInCanvas, canvasH: s.canvasH });

// 1) 图标放大（等价于桌面缩放 / Ctrl+滚轮调大图标）：网格 124×167，5~6 行一列
await setDesktop({ grid: { cw: 124, ch: 167, ox: 0, oy: 0, cols: 20, rows: 6 } });
await sleep(1700);
s = await snap();
show('放大图标后(自动刷新)', { note: s.note, cta: s.cta, dis: s.ctaDisabled, icons: s.icons, cols: s.tileCols, outT: s.outTiles, outL: s.outLabels, block: s.blockInCanvas, canvasH: s.canvasH });
if (!s.note.includes('检测到桌面')) throw new Error('未自动检测到桌面变化');

// 2) 整理 + 撤销
await ev(`document.getElementById('ctaBtn').click()`);
await sleep(900);
s = await snap();
show('放大后整理', { note: s.note, cta: s.cta, dis: s.ctaDisabled, outT: s.outTiles, outL: s.outLabels });
if (!s.cta.includes('已整理')) throw new Error('整理后按钮状态不对');
await ev(`document.getElementById('undoBtn').click()`);
await sleep(900);
s = await snap();
show('放大后撤销', { note: s.note, cta: s.cta, dis: s.ctaDisabled, outT: s.outTiles, outL: s.outLabels });
if (s.outTiles || s.outLabels) throw new Error('撤销后图标出了画布');

// 3) 缩小分辨率到 1366×728
await setDesktop({ work: { w: 1366, h: 728 }, grid: { cw: 93, ch: 125, ox: 0, oy: 0, cols: 14, rows: 5 } });
await sleep(1700);
s = await snap();
show('分辨率 1366×728', { note: s.note, cta: s.cta, dis: s.ctaDisabled, outT: s.outTiles, outL: s.outLabels, block: s.blockInCanvas, canvasH: s.canvasH });
if (s.outTiles || s.outLabels) throw new Error('分辨率变小后图标出界');

// 4) 容量吃紧：留白模式自动收回空格；仍放不下则禁用整理并提示，绝不越界
await setDesktop({ work: { w: 2560, h: 1380 }, grid: { cw: 124, ch: 167, ox: 0, oy: 0, cols: 4, rows: 9 } });
await sleep(1700);
await ev(`document.querySelector('.spacing button[data-gap="loose"]').click()`);
await sleep(300);
s = await snap();
show('36 格 + 留白(自动收回)', { note: s.note, cta: s.cta, dis: s.ctaDisabled, cols: s.tileCols, outT: s.outTiles, outL: s.outLabels });
if (s.ctaDisabled) throw new Error('36 格应能放下 35 项（留白自动收回）');

await setDesktop({ grid: { cw: 124, ch: 167, ox: 0, oy: 0, cols: 4, rows: 6 } });
await sleep(1700);
s = await snap();
show('24 格放 35 项(溢出保护)', { note: s.note, cta: s.cta, dis: s.ctaDisabled, outT: s.outTiles, outL: s.outLabels, block: s.blockInCanvas });
if (!s.ctaDisabled) throw new Error('网格不足时应禁用整理');
if (!s.note.includes('放不下')) throw new Error('网格不足时缺少提示');
if (s.outTiles || s.outLabels) throw new Error('溢出预览有图标出了画布');

// 5) 恢复宽松网格后可以正常整理
await setDesktop({ grid: { cw: 124, ch: 167, ox: 0, oy: 0, cols: 20, rows: 6 } });
await sleep(1700);
await ev(`document.querySelector('.spacing button[data-gap="near"]').click()`);
await sleep(300);
s = await snap();
show('恢复 20×6 后', { note: s.note, cta: s.cta, dis: s.ctaDisabled });
if (s.ctaDisabled) throw new Error('恢复网格后应可整理');

console.log('ALL SCALE CHECKS PASSED');
ws.close(); chrome.kill(); process.exit(0);
