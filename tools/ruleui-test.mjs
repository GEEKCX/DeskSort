// 规则清单精修验证：优先级序号、图标选中态、细分可读小标题、人话翻译、联动
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const appHtml = 'E:/My software/桌序/app/index.html';
const profile = join(tmpdir(), 'desksort_ruleui_prof');
const port = 9381;
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`,
  '--window-size=1480,930', '--force-device-scale-factor=1',
  pathToFileURL(appHtml).href,
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getPage() {
  for (let i = 0; i < 80; i++) {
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
await new Promise((r) => ws.addEventListener('open', r));
let seq = 0;
const pending = new Map();
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
});
function cmd(method, params = {}) {
  return new Promise((resolve) => { const id = ++seq; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
}
async function evalJs(expression) {
  const r = await cmd('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.text);
  return r.result?.result?.value;
}
await sleep(1200);

const checks = [];
function check(name, pass, detail) { checks.push({ name, pass, detail }); console.log((pass ? 'PASS ' : 'FAIL ') + name + (detail ? ' :: ' + detail : '')); }

// 1. 优先级序号 1..N 连续
const nums = await evalJs(`Array.from(document.querySelectorAll('.rule .grip-num')).map(e=>e.textContent.trim())`);
check('优先级序号连续 1..N', nums.join(',') === nums.map((_, i) => i + 1).join(','), nums.join(','));

// 2. 序号手柄仍可拖拽（pointerdown 绑定仍在 .grip 上）——检查元素存在且有 tabindex/title 语义
const gripTitles = await evalJs(`Array.from(document.querySelectorAll('.rule .grip')).map(e=>e.getAttribute('title'))`);
check('序号手柄保留拖拽语义', gripTitles.every(t => t && t.includes('优先级')), gripTitles[0]);

// 3. 每条规则图标注入了规则色 --rc
const rcOk = await evalJs(`Array.from(document.querySelectorAll('.rule')).every(r=>{const v=r.style.getPropertyValue('--rc');return v && v.trim().length>0;})`);
check('规则图标注入分类色', rcOk === true, String(rcOk));

// 4. 展开文件夹规则，检查细分小标题 + 人话翻译
await evalJs(`(function(){var r=document.querySelector('.rule[data-id="folder"] .rule-toggle');r&&r.click();})()`);
await sleep(400);
const headline = await evalJs(`(function(){var h=document.querySelector('.rule[data-id="folder"] .sub-headline');return h?h.textContent.trim():'';})()`);
check('细分小标题可读', headline.includes('文件夹优先') && headline.includes('实体文件夹'), headline);
const subNames = await evalJs(`Array.from(document.querySelectorAll('.rule[data-id="folder"] .sub-name')).map(e=>e.textContent.trim())`);
check('细分格式键已翻译成人话', subNames.includes('文件夹快捷方式') && subNames.includes('实体文件夹'), subNames.join(' / '));

// 5. 展开 doc 规则（多种格式），检查 PDF/Word 等人话翻译与动态小标题
await evalJs(`(function(){var r=document.querySelector('.rule[data-id="doc"] .rule-toggle');r&&r.click();})()`);
await sleep(300);
const docNames = await evalJs(`Array.from(document.querySelectorAll('.rule[data-id="doc"] .sub-name')).map(e=>e.textContent.trim())`);
check('doc 细分格式键翻译成人话', docNames.some(n => /PDF|Word|Excel/.test(n)), docNames.join(' / '));
const docHeadline = await evalJs(`(function(){var h=document.querySelector('.rule[data-id="doc"] .sub-headline');return h?h.textContent.trim():'';})()`);
check('doc 细分小标题含先后顺序', docHeadline.includes('先后') || docHeadline.includes('→'), docHeadline);

// 6. 规则图标选中态：展开的规则图标带朱红描边色（CSS 计算色含 ver 值或 class 状态）
const openGlyph = await evalJs(`(function(){var g=document.querySelector('.rule.is-open .rule-glyph');if(!g)return '';var b=getComputedStyle(g).borderColor;return b;})()`);
check('展开规则图标有朱红描边', /191,\s*58,\s*27/.test(openGlyph), openGlyph);

// 7. 图例联动仍然工作：悬停文件夹图例行，图标高亮数 > 0
const hiCount = await evalJs(`(function(){var row=document.querySelector('.legend-row[data-rule="folder"]');if(!row)return -1;row.dispatchEvent(new MouseEvent('mouseenter',{bubbles:false}));return document.querySelectorAll('.icon.is-hi').length;})()`);
check('图例联动高亮图标', hiCount > 0, 'hi=' + hiCount);

const ok = checks.every(c => c.pass);
ws.close(); chrome.kill();
console.log('\n' + (ok ? 'ALL PASS' : 'SOME FAILED'));
process.exit(ok ? 0 : 1);
