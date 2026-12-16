// 真实 Tauri 窗口端到端测试：node tools/e2e_desksort.mjs <status|apply|undo>
// 需要以 WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9444 启动桌序
import { writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const mode = process.argv[2] || 'status';
const port = 9444;
const outDir = join(tmpdir(), 'desksort_e2e');
mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = list.find((t) => t.type === 'page');
if (!page) throw new Error('no page target');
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
  const r = await send('Page.captureScreenshot', { format: 'png' });
  const file = join(outDir, name + '.png');
  writeFileSync(file, Buffer.from(r.data, 'base64'));
  return file;
}
const stateExpr = `(() => {
  const q = (s) => document.querySelector(s);
  return {
    hasTauri: !!window.__TAURI__,
    title: document.title,
    note: q('#barNote').textContent,
    cta: q('#ctaBtn').textContent.trim(),
    ctaDisabled: q('#ctaBtn').disabled,
    undoDisabled: q('#undoBtn').disabled,
    appliedClass: q('#app').classList.contains('is-applied'),
    viewBefore: q('#app').classList.contains('view-before'),
    stamp: q('#stampTime').textContent,
    iconCount: document.querySelectorAll('.icon').length,
    imgCount: document.querySelectorAll('.icon img').length,
    zones: [...document.querySelectorAll('.zone:not(.is-empty) .zone-label')].map(e => e.textContent),
    stats: q('#statsLeft').textContent,
    fs: getComputedStyle(q('#canvas')).getPropertyValue('--fs'),
    canvasH: q('#canvas').style.height,
    win: { w: window.outerWidth, h: window.outerHeight, dpr: window.devicePixelRatio }
  };
})()`;

if (mode === 'status') {
  console.log(JSON.stringify(await evaluate(stateExpr), null, 2));
  console.log(await shot('status'));
} else if (mode === 'apply') {
  const before = await evaluate(stateExpr);
  const shotBefore = await shot('01_before_view');
  const realBefore = await evaluate(`window.__TAURI__.core.invoke('scan_desktop')`);
  writeFileSync(join(outDir, 'scan_before.json'), JSON.stringify(realBefore));
  console.log('before:', JSON.stringify({ iconCount: before.iconCount, note: before.note, stats: before.stats, auto: realBefore.autoArrange, grid: realBefore.grid }));

  // 切到「整理前」看一眼再回来
  await evaluate(`document.getElementById('tglBefore').click()`);
  await sleep(700);
  const shotRealBefore = await shot('02_before_actual');
  await evaluate(`document.getElementById('tglAfter').click()`);
  await sleep(500);

  // 点「就按这样整理」
  await evaluate(`document.getElementById('ctaBtn').click()`);
  for (let i = 0; i < 40; i++) {
    await sleep(250);
    const s = await evaluate(stateExpr);
    if (s.appliedClass || s.note.startsWith('整理失败')) break;
  }
  const after = await evaluate(stateExpr);
  const shotAfter = await shot('03_applied');
  const realAfter = await evaluate(`window.__TAURI__.core.invoke('scan_desktop')`);
  writeFileSync(join(outDir, 'scan_after.json'), JSON.stringify(realAfter));
  console.log('after:', JSON.stringify({ appliedClass: after.appliedClass, note: after.note, cta: after.cta, stamp: after.stamp, stats: after.stats, auto: realAfter.autoArrange, grid: realAfter.grid, canUndo: realAfter.canUndo, undoSnapLen: (realAfter.undoSnapshot || []).length }, null, 1));
  // 打印整理后每个图标的实际位置，便于核对分区
  const byRule = {};
  // 从布局推断：拿当前页面的 DOM transform 不直观，直接打印真实位置
  console.log('items:', realAfter.items.map(i => `${i.kind}:${i.name}@(${i.x},${i.y})`).join(' | '));
  console.log('shots:', shotBefore, shotRealBefore, shotAfter);
} else if (mode === 'undo') {
  await evaluate(`document.getElementById('undoBtn').click()`);
  for (let i = 0; i < 40; i++) {
    await sleep(250);
    const s = await evaluate(stateExpr);
    if (!s.undoDisabled || s.note.startsWith('撤销失败')) break;
  }
  const after = await evaluate(stateExpr);
  const shotUndo = await shot('04_undone');
  const realAfter = await evaluate(`window.__TAURI__.core.invoke('scan_desktop')`);
  writeFileSync(join(outDir, 'scan_undone.json'), JSON.stringify(realAfter));
  console.log('undone:', JSON.stringify({ note: after.note, viewBefore: after.viewBefore, undoDisabled: after.undoDisabled, cta: after.cta, stats: after.stats, auto: realAfter.autoArrange, grid: realAfter.grid, canUndo: realAfter.canUndo }, null, 1));
  console.log('shot:', shotUndo);
}
ws.close();
process.exit(0);
