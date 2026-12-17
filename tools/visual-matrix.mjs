// 发布前视觉回归矩阵：2 主题 × 6 状态 × 3 档缩放（100% / 125% / 150%）
// 输出：tools/out/p2_matrix/<主题>_<缩放>/<状态>.png
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const app = 'E:/My software/桌序/app/index.html';
const root = 'E:/My software/桌序/tools/out/p2_matrix';
mkdirSync(root, { recursive: true });

const ZOOMS = [
  { id: '100', width: 1480, height: 930, dsf: 1 },
  { id: '125', width: 1184, height: 744, dsf: 1.25 },
  { id: '150', width: 987, height: 620, dsf: 1.5 },
];
const STATES = ['default', 'menu', 'applied', 'history', 'rule', 'about'];
const profile = join(tmpdir(), 'desksort_matrix_' + Date.now());
const port = 9474;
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
  if (r.result?.exceptionDetails) console.error('page error:', r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
  return r.result?.result?.value;
}
async function reload() { await cmd('Page.reload'); await sl(2000); }
async function shot(file) {
  const r = await cmd('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  writeFileSync(join(root, file), Buffer.from(r.result.data, 'base64'));
  console.log('saved', file);
}

await cmd('Page.enable'); await sl(2200);
let count = 0;
for (const theme of ['pine', 'lamp', 'gallant']) {
  for (const z of ZOOMS) {
    const dir = `${theme}_${z.id}`;
    mkdirSync(join(root, dir), { recursive: true });
    await cmd('Emulation.setDeviceMetricsOverride', {
      width: z.width, height: z.height, deviceScaleFactor: z.dsf, mobile: false,
    });
    // 每个组合都从同一干净状态开始：清历史与上手标记、定主题，保留 R2 三步引导条
    await ev(`(function(){
      localStorage.removeItem('desksort.mock.history');
      localStorage.removeItem('desksort.onboardDone');
      localStorage.setItem('desksort.pinHint','1');
      window.__desksortTheme.setMode('${theme}');
    })()`);
    // 配置保存是 250ms 节流：等它落盘再刷新，否则会被旧配置拉回上一主题
    await sl(650);
    await reload();
    const applied = await ev(`document.documentElement.getAttribute('data-theme')`);
    if (applied !== theme) {
      await ev(`window.__desksortTheme.setMode('${theme}')`);
      await sl(400);
    }

    await shot(`${dir}/01_default.png`); count++;

    await ev(`document.getElementById('themeBtn').click()`); await sl(220);
    await shot(`${dir}/02_menu.png`); count++;
    await ev(`document.getElementById('themeBtn').click(); if(document.activeElement) document.activeElement.blur();`); await sl(140);

    await ev(`document.getElementById('ctaBtn').click()`); await sl(1600);
    await shot(`${dir}/03_applied.png`); count++;

    await ev(`document.getElementById('historyBox').open=true; document.querySelector('.rules-panel').scrollTop=9999`); await sl(220);
    await shot(`${dir}/04_history.png`); count++;

    await ev(`document.querySelector('.rules-panel').scrollTop=0; var b=document.querySelector('.rule .rule-toggle'); if(b) b.click()`); await sl(240);
    await shot(`${dir}/05_rule.png`); count++;

    await ev(`document.getElementById('aboutBtn').click()`); await sl(260);
    await shot(`${dir}/06_about.png`); count++;
    await ev(`document.getElementById('aboutClose').click()`); await sl(140);
  }
}
await cmd('Emulation.clearDeviceMetricsOverride');
console.log(`MATRIX DONE ${count} shots (${STATES.length} states × ${ZOOMS.length} zooms × 3 themes)`);
ws.close(); ch.kill();
