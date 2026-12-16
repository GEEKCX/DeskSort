// 页面尺寸/溢出测量（开发辅助）：node tools/measure.mjs [要点击的选择器...]
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const appHtml = 'E:/My software/桌序/app/index.html';
const profile = join(tmpdir(), 'desksort_chrome_prof_measure');
const port = 9335;
mkdirSync(profile, { recursive: true });
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`,
  '--window-size='+(process.env.WIN_W||1480)+','+(process.env.WIN_H||930), '--force-device-scale-factor=1', pathToFileURL(appHtml).href,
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
await send('Runtime.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: +(process.env.WIN_W||1480), height: +(process.env.WIN_H||930), deviceScaleFactor: 1, mobile: false });
await sleep(1600);
for (const sel of process.argv.slice(2)) { await evaluate(`document.querySelector(${JSON.stringify(sel)}).click()`); await sleep(500); }

if (process.env.HOVER) { await evaluate(`(() => { const el = document.querySelector('.rule[data-id="${process.env.HOVER}"]'); el.dispatchEvent(new MouseEvent('mouseenter')); return 1; })()`); await sleep(350); }
const out = await evaluate(`(() => {
  const r = (el) => { const b = el.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; };
  const rf = (el) => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
  const canvas = document.getElementById('canvas');
  const cs = getComputedStyle(canvas);
  const vars = {}; ['--cw','--tile','--tile-r','--ifs','--zfs','--zdot','--chip-h'].forEach(k => vars[k] = cs.getPropertyValue(k).trim());
  const block = document.querySelector('.desk-block');
  const blockR = block && getComputedStyle(block).display !== 'none' && getComputedStyle(block).opacity !== '0' ? rf(block) : null;
  const bands = [...document.querySelectorAll('.band')].map(b => ({ rule: b.dataset.rule, rect: r(b), alt: b.classList.contains('alt'), sep: b.classList.contains('sep') }));
  const chips = [...document.querySelectorAll('.zone-chip')].map(c => {
    const cr = rf(c);
    const icons = [...document.querySelectorAll('.icon')];
    let hit = 0, hitText = '';
    for (const ic of icons) {
      const t = ic.querySelector('.tile'), l = ic.querySelector('.icon-label');
      if (l.textContent === c.textContent) continue;
      for (const part of [t, l]) {
        const pr = rf(part);
        if (cr.x < pr.r - 0.5 && pr.x < cr.r - 0.5 && cr.y < pr.b - 0.5 && pr.y < cr.b - 0.5) { hit++; hitText = l.textContent; }
      }
    }
    return { rule: c.dataset.rule, text: c.textContent, rect: r(c), insideBlock: blockR ? (cr.x >= blockR.x - 0.5 && cr.r <= blockR.r + 0.5) : false, ellipsis: c.querySelector('span').scrollWidth > c.querySelector('span').clientWidth + 1, hits: hit, hitText };
  });
  const icons = [...document.querySelectorAll('.icon')].map(e => {
    const tile = e.querySelector('.tile'), lab = e.querySelector('.icon-label');
    return { rule: e.dataset.rule, rect: r(e), tile: r(tile), label: r(lab), text: lab.textContent };
  });
  const inside = blockR ? icons.filter(i => { const b = rf({ getBoundingClientRect: () => ({ x: i.rect[0], y: i.rect[1], width: i.rect[2], height: i.rect[3], right: i.rect[0]+i.rect[2], bottom: i.rect[1]+i.rect[3] }) }); return false; }).length : 0;
  // 列/行分布：按 tile 左上角聚类
  const xs = {}, ys = {};
  icons.forEach(i => { xs[i.tile[0]] = (xs[i.tile[0]] || 0) + 1; ys[i.tile[1]] = (ys[i.tile[1]] || 0) + 1; });
  const labTrunc = [...document.querySelectorAll('.icon-label')].filter(l => l.scrollWidth > l.clientWidth + 1).length;
  const surf = document.getElementById('surface');
  const pp = document.querySelector('.preview-panel'), rp = document.querySelector('.rules-panel');
  return { canvas: r(canvas), surface: r(surf), scale: vars, block: block ? r(block) : null, blockInCanvas: blockR ? (blockR.x >= rf(canvas).x - 0.5 && blockR.r <= rf(canvas).r + 0.5) : false,
    focus: { canvas: canvas.classList.contains('focusing'), hiBands: document.querySelectorAll('.band.is-hi').length, hiIcons: document.querySelectorAll('.icon.is-hi').length, hiChips: document.querySelectorAll('.zone-chip.is-hi').length, peer: document.querySelectorAll('.rule.is-peer').length },
    bands: bands.length, bandRects: bands.map(b => b.rule + '@' + b.rect.join(',')), chips, iconCount: icons.length, colXs: Object.keys(xs).length, rowYs: Object.keys(ys).length,
    icons, labelTruncated: labTrunc + '/' + icons.length,
    preview: { clientH: pp.clientHeight, scrollH: pp.scrollHeight }, rules: { clientH: rp.clientHeight, scrollH: rp.scrollHeight },
    body: r(document.getElementById('app')), overflowX: document.documentElement.scrollWidth - innerWidth };
})()`);
console.log(JSON.stringify(out, null, 1));
ws.close(); chrome.kill(); process.exit(0);
