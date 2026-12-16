// v0.1.6 交付走查：自定义规则弹层、编辑态、整理记录时间线、关于页
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const profile = join(tmpdir(), 'desksort_review016_' + Date.now());
const out = 'E:/My software/桌序/tools/out';
const ch = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  `--user-data-dir=${profile}`, '--remote-debugging-port=9431', '--window-size=1480,930',
  '--force-device-scale-factor=1', pathToFileURL('E:/My software/桌序/app/index.html').href], { stdio: 'ignore' });
const sl = (ms) => new Promise((r) => setTimeout(r, ms));
async function pg() { for (let i = 0; i < 80; i++) { try { const l = await (await fetch('http://127.0.0.1:9431/json/list')).json(); const p = l.find((t) => t.type === 'page' && t.url.includes('index.html')); if (p) return p; } catch {} await sl(250); } throw new Error('nf'); }
const p = await pg(); const ws = new WebSocket(p.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let n = 0; const pend = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
function cmd(method, params = {}) { return new Promise((r) => { const id = ++n; pend.set(id, r); ws.send(JSON.stringify({ id, method, params })); }); }
async function ev(x) { return (await cmd('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true })).result?.result?.value; }
async function shot(name) {
  const r = await cmd('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  const fs = await import('node:fs');
  fs.writeFileSync(join(out, name), Buffer.from(r.result.data, 'base64'));
  console.log('saved', name);
}
await cmd('Page.enable'); await sl(1700);
await shot('v016_01_default.png');

await ev(`document.getElementById('addBtn').click()`); await sl(150);
await ev(`(function(){var s=function(i,v){var e=document.getElementById(i);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}))};s('crName','临时图片');s('crKw','海边, 截图');s('crExt','png, jpg')})()`); await sl(150);
await shot('v016_02_custom_rule_form.png');
await ev(`document.getElementById('crSave').click()`); await sl(450);
await shot('v016_03_custom_rule_added.png');

await ev(`document.getElementById('ctaBtn').click()`); await sl(1300);
await ev(`document.getElementById('historyBox').open=true; document.querySelector('.rules-panel').scrollTop=9999`); await sl(200);
await shot('v016_04_history.png');

await ev(`document.getElementById('aboutBtn').click()`); await sl(250);
await shot('v016_05_about.png');
ws.close(); ch.kill();
