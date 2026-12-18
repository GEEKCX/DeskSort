// 细节修复走查截图：整理记录「再点一次确认」状态 × 三主题 + 对比度实测
// 输出：tools/out/confirm/{restore,clear}-{pine,lamp,gallant}.png 与全窗图
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeFileSync, mkdirSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const pageUrl = 'E:/My software/桌序/app/index.html';
const outDir = 'E:/My software/桌序/tools/out/confirm';
mkdirSync(outDir, { recursive: true });
const port = 9521;
const profile = join(tmpdir(), 'desksort_confirm_' + Date.now());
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
async function shot(name, clip) {
  const params = { format: 'png' };
  if (clip) params.clip = { x: clip.x, y: clip.y, width: clip.width, height: clip.height, scale: 1 };
  const r = await cmd('Page.captureScreenshot', params);
  writeFileSync(join(outDir, name), Buffer.from(r.result.data, 'base64'));
  console.log('saved', name);
}
await cmd('Page.enable'); await cmd('Runtime.enable');
await cmd('Emulation.setDeviceMetricsOverride', { width: 1480, height: 930, deviceScaleFactor: 1, mobile: false });

const now = Date.now();
const seedHist = [
  { id: 'h1', ts: now - 6 * 60000, label: '整理 28 个图标', moved: 28, snapshot: [] },
  { id: 'h2', ts: now - 26 * 3600000, label: '整理 22 个图标', moved: 22, snapshot: [] },
  { id: 'h3', ts: now - 3 * 86400000, label: '整理 31 个图标', moved: 31, snapshot: [] }
];

for (const theme of ['pine', 'lamp', 'gallant']) {
  await ev(`(function(){
    try {
      localStorage.clear();
      localStorage.setItem('desksort.pinHint','1');
      localStorage.setItem('desksort.onboardDone','1');
      localStorage.setItem('desksort.themeMode','${theme}');
      localStorage.setItem('desksort.mock.config', JSON.stringify({ theme: '${theme}' }));
      localStorage.setItem('desksort.mock.history', JSON.stringify(${JSON.stringify(seedHist)}));
    } catch (e) {}
    return 1;
  })()`);
  await cmd('Page.reload', { ignoreCache: true });
  await sl(2200);

  // 展开整理记录
  await ev(`(function(){
    var box=document.getElementById('historyBox'); box.open=true;
    box.scrollIntoView({block:'center'});
    return 1;
  })()`);
  await sl(250);

  const rect = await ev(`(function(){
    var r=document.getElementById('historyBox').getBoundingClientRect();
    return { x: Math.max(0, r.left - 14), y: Math.max(0, r.top - 12), width: Math.min(360, r.width + 28), height: r.height + 24 };
  })()`);

  // 1) 回到这里 → 再点一次确认
  await ev(`document.querySelector('.history-row [data-back]').click()`);
  await sl(180);
  let info = await ev(`(function(){
    function rgb(s){var m=s.match(/rgba?\\(([^)]+)\\)/);if(m){var a=m[1].split(/[ ,\\/]+/).map(Number);return [a[0],a[1],a[2]];}m=s.match(/color\\(srgb ([^)]+)\\)/);if(m){var a=m[1].split(/[ \\/]+/).map(Number);return [a[0]*255,a[1]*255,a[2]*255];}return null;}
    function lum(c){return c.map(function(v){v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);}).reduce(function(a,v,i){return a+v*[0.2126,0.7152,0.0722][i];},0);}
    function cr(a,b){var l1=lum(rgb(a)),l2=lum(rgb(b));if(l1<l2){var t=l1;l1=l2;l2=t;}return ((l1+0.05)/(l2+0.05)).toFixed(2);}
    var b=document.querySelector('.history-row [data-back].is-confirm');
    var cs=getComputedStyle(b);
    return { text:b.textContent, color:cs.color, bg:cs.backgroundColor, contrast:cr(cs.color,cs.backgroundColor), viewBefore:document.getElementById('app').classList.contains('view-before') };
  })()`);
  console.log(theme, 'restore-confirm', JSON.stringify(info));
  await shot(`restore-${theme}.png`, rect);
  await shot(`restore-${theme}-full.png`);

  // 2) 清空记录 → 再点一次确认（会先复位上一个确认态）
  await ev(`document.getElementById('historyClear').click()`);
  await sl(180);
  info = await ev(`(function(){
    var b=document.getElementById('historyClear');
    var cs=getComputedStyle(b);
    var back=document.querySelector('.history-row [data-back]');
    return { text:b.textContent, color:cs.color, border:cs.borderColor, bg:cs.backgroundColor, restoreReset: back.textContent==='回到这里' && !back.classList.contains('is-confirm'), count:document.getElementById('historyCount').textContent };
  })()`);
  console.log(theme, 'clear-confirm', JSON.stringify(info));
  await shot(`clear-${theme}.png`, rect);
}

// 3) Escape 复位验证
await ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
await sl(120);
const esc = await ev(`(function(){var b=document.getElementById('historyClear');return { text:b.textContent, confirm: b.classList.contains('is-confirm') };})()`);
console.log('escape-reset', JSON.stringify(esc));

console.log('exceptions', exceptions.length ? exceptions.join('\n') : 'none');
ws.close(); ch.kill();
process.exit(0);
