// 主题原型走查截图：松烟（现状）与 青灯（新主题）
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const root = 'E:/My software/桌序/tools/ui-review';
const out = join(root, 'out');
mkdirSync(out, { recursive: true });
const profile = join(tmpdir(), 'desksort_theme_' + Date.now());
const port = 9451;
const ch = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, '--window-size=1480,930',
  '--force-device-scale-factor=1', pathToFileURL(join(root, 'proto/index.html')).href], { stdio: 'ignore' });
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
await cmd('Page.enable'); await sl(1900);

// 1) 松烟：默认
await shot('t_light_01_default.png');

// 2) 松烟：主题菜单打开
await ev(`document.getElementById('themeBtn').click()`); await sl(220);
await shot('t_light_02_menu.png');
await ev(`document.getElementById('themeBtn').click()`); await sl(120);

// 3) 切到青灯：默认
await ev(`window.__desksortTheme.setMode('lamp'); if(document.activeElement) document.activeElement.blur();`); await sl(450);
await shot('t_lamp_01_default.png');

// 4) 青灯：主题菜单
await ev(`document.getElementById('themeBtn').click()`); await sl(220);
await shot('t_lamp_02_menu.png');
await ev(`document.getElementById('themeBtn').click()`); await sl(120);
await ev(`if(document.activeElement) document.activeElement.blur();`);

// 5) 青灯：整理后（印章）
await ev(`document.getElementById('ctaBtn').click()`); await sl(1400);
await shot('t_lamp_03_applied.png');

// 6) 青灯：整理记录展开
await ev(`document.getElementById('historyBox').open=true; document.querySelector('.rules-panel').scrollTop=9999`); await sl(220);
await shot('t_lamp_04_history.png');

// 7) 青灯：展开一条规则
await ev(`document.querySelector('.rules-panel').scrollTop=0; var b=document.querySelector('.rule .rule-toggle'); if(b) b.click()`); await sl(250);
await shot('t_lamp_05_rule_open.png');

// 8) 青灯：关于
await ev(`document.getElementById('aboutBtn').click()`); await sl(260);
await shot('t_lamp_06_about.png');
await ev(`document.getElementById('aboutClose').click()`); await sl(150);

// 9) 回到松烟：菜单里选跟随系统/松烟路径验证（用按钮 + 点选）
await ev(`document.getElementById('themeBtn').click()`); await sl(200);
const clicked = await ev(`(function(){var el=document.querySelector('.theme-opt[data-mode="pine"]'); if(!el) return 'no-opt'; el.click(); return 'ok';})()`);
await sl(380);
console.log('menu-select-pine:', clicked, '=>', await ev(`document.documentElement.getAttribute('data-theme')`));

ws.close(); ch.kill();
