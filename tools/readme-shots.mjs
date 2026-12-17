// README 截图：main.png（松烟首屏+引导）、about.png（关于页）、lamp.png（青灯·已整理）、gallant.png（果敢·已整理）、p1.png（松烟·已整理·放大）
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeFileSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const pageUrl = 'E:/My software/桌序/app/index.html';
const outDir = 'E:/My software/桌序/docs/screenshots';
const port = 9511;
const profile = join(tmpdir(), 'desksort_readme_' + Date.now());
const ch = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  '--force-color-profile=srgb', `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`,
  '--window-size=1480,930', '--force-device-scale-factor=1', pathToFileURL(pageUrl).href], { stdio: 'ignore' });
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
let n = 0; const pend = new Map(); const exceptions = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.method === 'Runtime.exceptionThrown') exceptions.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
});
const cmd = (method, params = {}) => new Promise((r) => { const id = ++n; pend.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
async function ev(x) {
  const r = await cmd('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
  return r.result?.result?.value;
}
async function shot(name) {
  const r = await cmd('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(outDir, name), Buffer.from(r.result.data, 'base64'));
  console.log('saved', name);
}
async function setTheme(theme, fresh) {
  await ev(`(function(){
    try{
      if(${fresh ? 'true' : 'false'}){ localStorage.clear(); localStorage.setItem('desksort.pinHint','1'); }
      localStorage.setItem('desksort.themeMode','${theme}');
      var cfg={}; try{cfg=JSON.parse(localStorage.getItem('desksort.mock.config')||'{}')}catch(e){}
      cfg.theme='${theme}';
      localStorage.setItem('desksort.mock.config', JSON.stringify(cfg));
    }catch(e){}
    return 1;
  })()`);
  await cmd('Page.reload', { ignoreCache: true });
  await sl(2400);
}

await cmd('Page.enable'); await cmd('Runtime.enable');
await cmd('Emulation.setDeviceMetricsOverride', { width: 1480, height: 930, deviceScaleFactor: 1, mobile: false });
await setTheme('pine', true);

// 1) main.png：松烟首屏（含三步引导条，默认全览）
await shot('main.png');

// 2) about.png：关于页（简介展开、说明收起）
await ev(`document.getElementById('aboutBtn').click()`); await sl(500);
await shot('about.png');
await ev(`document.getElementById('aboutClose').click()`); await sl(350);

// 3) p1.png：已整理 · 放大（标签 12px）
await ev(`document.getElementById('ctaBtn').click()`); await sl(1600);
await ev(`document.querySelector('[data-fit="fill"]').click()`); await sl(900);
await shot('p1.png');

// 4) lamp.png：青灯 · 已整理 · 全览
await setTheme('lamp', false);
await ev(`document.querySelector('[data-fit="focus"]').click()`); await sl(800);
await ev(`document.getElementById('ctaBtn').click()`); await sl(1600);
await shot('lamp.png');

// 5) gallant.png：果敢（蓝白红）· 已整理 · 全览
await setTheme('gallant', true);
await ev(`document.querySelector('[data-fit="focus"]').click()`); await sl(800);
await ev(`document.getElementById('ctaBtn').click()`); await sl(1600);
await shot('gallant.png');

console.log('脚本异常:', exceptions.length ? exceptions : '无');
ws.close(); ch.kill(); process.exit(exceptions.length ? 1 : 0);
