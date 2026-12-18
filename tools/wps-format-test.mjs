// 文档规则 · WPS 家族与微软 Office 格式支持：
// 1) 文档规则把所有 Word / WPS 文字 / Excel / WPS 表格 / PPT / WPS 演示 / PDF / OFD 归入同一组；
// 2) 组内细分按「版式 → 文字 → 表格 → 演示 → 其它」排，并全部翻译成中文名，不再露出裸 ET / DPS / WPT；
// 3) 规则说明与细分小标题点出 WPS。
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const appHtml = 'E:/My software/桌序/app/index.html';
const outDir = 'E:/My software/桌序/tools/out/wps';
mkdirSync(outDir, { recursive: true });
const profile = join(tmpdir(), 'desksort_wps_' + Date.now());
const port = 9385;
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
const exceptions = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.method === 'Runtime.exceptionThrown') {
    exceptions.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  }
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
});
function cmd(method, params = {}) {
  return new Promise((resolve) => { const id = ++seq; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
}
async function ev(expression) {
  const r = await cmd('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
  return r.result?.result?.value;
}
await cmd('Runtime.enable');
await cmd('Page.enable');
await sleep(1400);

const checks = [];
function check(name, pass, detail) {
  checks.push({ name, pass });
  console.log((pass ? 'PASS ' : 'FAIL ') + name + (detail ? ' :: ' + detail : ''));
}

// 构造一张只含文档 / WPS 系文件的小桌面：kind 字段与后端 kind_by_ext 的归类一致
const files = [
  ['项目说明.pdf', 'pdf'],
  ['政策通知.ofd', 'ofd'],
  ['会议纪要.docx', 'docx'],
  ['旧合同.doc', 'doc'],
  ['活动方案.wps', 'wps'],
  ['文档模板.wpt', 'wpt'],
  ['预算表.et', 'et'],
  ['年度报表.xlsx', 'xlsx'],
  ['旧账目.xls', 'xls'],
  ['路演.dps', 'dps'],
  ['汇报.pptx', 'pptx'],
  ['施工说明.odt', 'odt'],
  ['课程安排.lnk', 'lnk'],
];
const items = [
  { index: 0, name: '回收站', kind: 'sys', ext: '', mtime: 1740000000, path: null, icon: null, x: 0, y: 5 },
  { index: 1, name: '项目归档', kind: 'folder', ext: '', mtime: 1740259200, path: null, icon: null, x: 93, y: 5 },
  ...files.map(([name, ext], i) => ({
    index: i + 2, name, kind: 'doc', ext, mtime: 1740518400 + i * 3600,
    path: null, icon: null,
    x: Math.floor((i + 2) / 11) * 93,
    y: ((i + 2) % 11) * 125 + 5,
  })),
];

await ev(`window.__mockSetDesktop(${JSON.stringify({ items, total: items.length })})`);
await ev(`document.getElementById('refreshBtn').click()`);
await sleep(700);

// 1. 文档规则计数与说明
const docRule = await ev(`(function(){
  var r = document.querySelector('.rule[data-id="doc"]');
  if (!r) return null;
  return {
    count: r.querySelector('.rule-count').textContent.trim(),
    cap: r.querySelector('.rule-cap').textContent.trim(),
    included: (r.querySelector('.extra-items') || {}).textContent || ''
  };
})()`);
check('文档规则存在', docRule !== null);
check('13 个文档 / WPS 图标全部归入文档规则', docRule && docRule.count === '13', docRule && docRule.count);
check('文档规则说明点出 WPS', docRule && /WPS/.test(docRule.cap), docRule && docRule.cap);
check('规则命中清单包含 WPS 三件套', docRule && ['活动方案.wps', '预算表.et', '路演.dps'].every((n) => docRule.included.includes(n)), docRule && docRule.included.slice(0, 80) + '…');

// 预览里这些图标也归在 doc 规则下
const previewDoc = await ev(`(function(){
  var els = Array.from(document.querySelectorAll('.icon[data-rule="doc"]'));
  return { n: els.length, exts: els.map(function(e){ return e.dataset.sub; }) };
})()`);
check('预览中 13 个图标归入文档色带', previewDoc.n === 13, JSON.stringify(previewDoc.exts));

// 2. 展开文档规则，检查细分顺序与中文标签
await ev(`(function(){ var r = document.querySelector('.rule[data-id="doc"] .rule-toggle'); if (r) r.click(); })()`);
await sleep(350);
const rows = await ev(`Array.from(document.querySelectorAll('.rule[data-id="doc"] .sub-row')).map(function(r){
  return { key: r.dataset.sub, name: r.querySelector('.sub-name').textContent.trim(), count: r.querySelector('.sub-count').textContent.trim() };
})`);
console.log('[doc sub rows]', JSON.stringify(rows));
const keys = rows.map((r) => r.key);
const expectedKeys = ['pdf', 'ofd', 'docx', 'doc', 'wps', 'wpt', 'xlsx', 'xls', 'et', 'pptx', 'dps', 'odt', 'lnk'];
check('细分顺序：版式 → 文字 → 表格 → 演示 → 其它', keys.join(',') === expectedKeys.join(','), keys.join(','));

const labelOf = {};
rows.forEach((r) => { labelOf[r.key] = r.name; });
check('WPS 文字 .wps 显示为「WPS 文字」', labelOf.wps === 'WPS 文字', labelOf.wps);
check('WPS 表格 .et 显示为「WPS 表格」', labelOf.et === 'WPS 表格', labelOf.et);
check('WPS 演示 .dps 显示为「WPS 演示」', labelOf.dps === 'WPS 演示', labelOf.dps);
check('WPS 模板与 OFD 也有中文名', labelOf.wpt === 'WPS 文字模板' && labelOf.ofd === 'OFD 版式文档', labelOf.wpt + ' / ' + labelOf.ofd);
check('Word / Excel / PPT 仍是中文名', labelOf.docx === 'Word 文档' && labelOf.xlsx === 'Excel 表格' && labelOf.pptx === 'PPT 演示', [labelOf.docx, labelOf.xlsx, labelOf.pptx].join(' / '));
check('没有任何细分段露出裸大写扩展名', rows.every((r) => /[一-龥]|PDF|OFD|WPS|Word|Excel|PPT|ODT|RTF|EPUB/.test(r.name)), rows.map((r) => r.name).join(' / '));
check('快捷方式仍叫快捷方式', labelOf.lnk === '快捷方式', labelOf.lnk);

const headline = await ev(`(function(){ var h = document.querySelector('.rule[data-id="doc"] .sub-headline'); return h ? h.textContent.trim() : ''; })()`);
check('细分小标题念出 WPS 的先后顺序', headline.includes('WPS 文字') && headline.includes('WPS 表格') && headline.includes('WPS 演示') && headline.includes('→'), headline);

const capFits = await ev(`(function(){ var c = document.querySelector('.rule[data-id="doc"] .rule-cap'); return c.scrollWidth <= c.clientWidth + 1; })()`);
check('文档规则说明在 1480 宽度下不被截断', capFits === true, String(capFits));

// 3. 截图存档，方便目视检查
const shot = await cmd('Page.captureScreenshot', { format: 'png' });
writeFileSync(join(outDir, 'doc_rule_wps.png'), Buffer.from(shot.result.data, 'base64'));

// 4. 用户手动拖过的旧细分顺序必须保留（只有「旧默认自动生成」的顺序才按新默认重算）
await ev(`(function(){ localStorage.setItem('desksort.mock.config', JSON.stringify({ sorts: { doc: { by: 'name', sub: true, order: ['lnk', 'pdf', 'docx'] } } })); location.reload(); })()`);
await sleep(1800);
const seeded = await ev(`localStorage.getItem('desksort.mock.config')`);
console.log('[seeded cfg]', seeded);
await ev(`window.__mockSetDesktop(${JSON.stringify({ items, total: items.length })})`);
await ev(`document.getElementById('refreshBtn').click()`);
await sleep(700);
await ev(`(function(){ var r = document.querySelector('.rule[data-id="doc"] .rule-toggle'); if (r) r.click(); })()`);
await sleep(350);
const manualKeys = await ev(`Array.from(document.querySelectorAll('.rule[data-id="doc"] .sub-row')).map(function(r){ return r.dataset.sub; })`);
check('手动调整过的 doc 细分顺序不被迁移覆盖',
  manualKeys.slice(0, 3).join(',') === 'lnk,pdf,docx' && manualKeys.slice(3).join(',') === 'ofd,doc,wps,wpt,xlsx,xls,et,pptx,dps,odt',
  manualKeys.join(','));

check('页面脚本无未捕获异常', exceptions.length === 0, exceptions.join(' | '));

const failed = checks.filter((c) => !c.pass);
ws.close(); chrome.kill();
console.log(`\n${checks.length - failed.length}/${checks.length} 通过` + (failed.length ? ' — 失败：' + failed.map((f) => f.name).join('；') : ' — ALL PASS'));
process.exit(failed.length ? 1 : 0);
