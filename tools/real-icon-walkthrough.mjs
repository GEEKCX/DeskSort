// R3 · 真实 Windows 图标走查：把真实图标注入 mock 数据，在松烟/青灯两套主题下截图。
// 输出的截图用于人工核对深色主题下的图标对比、快捷方式小箭头、图钉章与文字可读性。
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const app = 'E:/My software/桌序/app/index.html';
const iconDir = 'E:/My software/桌序/tools/out/realicons';
const out = 'E:/My software/桌序/tools/out/realicon_walk';
mkdirSync(out, { recursive: true });

// 为 35 个演示项分配真实图标，尽量覆盖各分类：系统/文件夹/应用/文档/媒体/其它
const ICONS = {
  sys: ['shell_031', 'shell_013', 'shell_014', 'shell_015', 'shell_012'],
  folder: ['res_003', 'res_004', 'shell_003', 'shell_004', 'shell_036', 'res_005', 'shell_019'],
  app: ['res_022', 'shell_021', 'shell_024', 'shell_025', 'shell_023', 'res_020', 'shell_017', 'shell_018', 'res_007'],
  doc: ['res_002', 'res_014', 'res_011', 'res_016', 'res_010', 'shell_020', 'res_015'],
  media: ['res_017', 'res_018', 'shell_040', 'shell_043'],
  other: ['shell_039', 'shell_044', 'shell_027', 'shell_047'],
};
function dataUri(name) {
  return 'data:image/png;base64,' + readFileSync(join(iconDir, name + '.png')).toString('base64');
}

const profile = join(tmpdir(), 'desksort_realicons_' + Date.now());
const port = 9486;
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
  if (r.result?.exceptionDetails) console.error('page error:', r.result.exceptionDetails.exception?.description);
  return r.result?.result?.value;
}
async function shot(name) {
  const r = await cmd('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  writeFileSync(join(out, name), Buffer.from(r.result.data, 'base64'));
  console.log('saved', name);
}

await cmd('Page.enable'); await sl(2400);

// 读取当前 mock 数据，按分类注入真实图标
const scan = await ev(`JSON.parse(JSON.stringify(window.__MOCK_SCAN__))`);
const counters = {};
const icons = scan.items.map((it) => {
  const pool = ICONS[it.kind] || ICONS.other;
  const i = (counters[it.kind] = (counters[it.kind] || 0) + 1) - 1;
  return dataUri(pool[i % pool.length]);
});
// 二次编码：把大段 JSON（含 35 个 base64 图标）变成纯 A-Za-z0-9+/= 字符串，
// 通过 CDP evaluate 传递时不会被表达式转义吃掉字符。
const payload = Buffer.from(JSON.stringify(icons), 'utf8').toString('base64');

for (const theme of ['pine', 'lamp']) {
  const stored = await ev(`(function(){ localStorage.setItem('desksort.mock.icons', atob('${payload}')); return localStorage.getItem('desksort.mock.icons').length; })()`);
  console.log(theme, 'stored icon payload length:', stored, 'expected:', payload.length);
  await ev(`(function(){
    localStorage.setItem('desksort.themeMode', '${theme}');
    // app.js 启动时会用后端配置校准主题，模拟配置里也写上，避免被拉回松烟
    try {
      var cfg = JSON.parse(localStorage.getItem('desksort.mock.config') || 'null');
      if (cfg) { cfg.theme = '${theme}'; localStorage.setItem('desksort.mock.config', JSON.stringify(cfg)); }
    } catch (e) {}
    localStorage.removeItem('desksort.onboardDone');
    localStorage.removeItem('desksort.pinHint');
    localStorage.removeItem('desksort.mock.history');
    window.__desksortTheme.setMode('${theme}');
  })()`);
  // 重新加载：mock.reset() 会从 localStorage 套用真实图标，boot 阶段直接读到
  await cmd('Page.reload');
  await sl(2200);
  const realCount = await ev(`document.querySelectorAll('.tile img.app-icon').length`);
  console.log(theme, 'real icons rendered:', realCount, '/', scan.items.length);
  await shot(`${theme}_01_real_default.png`);

  await ev(`document.querySelector('.rule .rule-toggle').click()`); await sl(320);
  await shot(`${theme}_02_real_rule.png`);

  await ev(`document.getElementById('ctaBtn').click()`); await sl(1700);
  await shot(`${theme}_03_real_applied.png`);
}
ws.close(); ch.kill();
