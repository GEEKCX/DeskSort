// 走查截图（正式版 app/）：两套主题 × 6 个状态
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const app = 'E:/My software/桌序/app/index.html';
const out = 'E:/My software/桌序/tools/out/v017_theme';
mkdirSync(out, { recursive: true });
const profile = join(tmpdir(), 'desksort_shots_' + Date.now());
const port = 9462;
const ch = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, '--window-size=1480,930',
  '--force-device-scale-factor=1', pathToFileURL(app).href], { stdio: 'ignore' });
const sl = (ms) => new Promise((r) => setTimeout(r, ms));
async function pg() {
  for (let i = 0; i < 80; i++) {
    try {
      const l = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const p = l.find((t) => t.type === 'page' && t.url.includes('index.html'));
      if (p) return p;
    } catch {}
    await sl(250);
  }
  throw new Error('page not found');
}
const p = await pg();
const ws = new WebSocket(p.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let n = 0; const pend = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
function cmd(method, params = {}) { return new Promise((r) => { const id = ++n; pend.set(id, r); ws.send(JSON.stringify({ id, method, params })); }); }
async function ev(x) {
  const r = await cmd('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) console.error('page error:', r.result.exceptionDetails.text, r.result.exceptionDetails.exception?.description || '');
  return r.result?.result?.value;
}
async function shot(name) {
  const r = await cmd('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  writeFileSync(join(out, name), Buffer.from(r.result.data, 'base64'));
  console.log('saved', name, 'theme=', await ev(`document.documentElement.getAttribute('data-theme')`));
}
async function reload() {
  await cmd('Page.reload');
  await sl(2100);
}
await cmd('Page.enable'); await sl(2100);

for (const theme of ['pine', 'lamp', 'gallant']) {
  // 每个主题都从干净的整理记录开始
  await ev(`localStorage.removeItem('desksort.mock.history'); localStorage.removeItem('desksort.onboardDone'); window.__desksortTheme.setMode('${theme}');`);
  await sl(500);
  await reload();

  // 1) 默认
  await shot(`${theme}_01_default.png`);

  // 2) 主题菜单
  await ev(`document.getElementById('themeBtn').click()`); await sl(260);
  await shot(`${theme}_02_menu.png`);
  await ev(`document.getElementById('themeBtn').click(); if(document.activeElement) document.activeElement.blur();`); await sl(140);

  // 3) 已整理
  await ev(`document.getElementById('ctaBtn').click()`); await sl(1500);
  await shot(`${theme}_03_applied.png`);

  // 4) 整理记录展开
  await ev(`document.getElementById('historyBox').open=true; document.querySelector('.rules-panel').scrollTop=9999`); await sl(240);
  await shot(`${theme}_04_history.png`);

  // 5) 展开一条规则
  await ev(`document.querySelector('.rules-panel').scrollTop=0; var b=document.querySelector('.rule .rule-toggle'); if(b) b.click()`); await sl(280);
  await shot(`${theme}_05_rule.png`);

  // 6) 关于
  await ev(`document.getElementById('aboutBtn').click()`); await sl(300);
  await shot(`${theme}_06_about.png`);
  await ev(`document.getElementById('aboutClose').click()`); await sl(160);
}
ws.close(); ch.kill();
