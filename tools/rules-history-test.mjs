// 无头浏览器回归：自定义规则（建立 / 试算 / 编辑 / 移除 / 持久化）与整理时间线。
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const profile = join(tmpdir(), 'desksort_rules_hist_' + Date.now());
const url = pathToFileURL('E:/My software/桌序/app/index.html').href;
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  `--user-data-dir=${profile}`, '--remote-debugging-port=9411', '--window-size=1480,930',
  '--force-device-scale-factor=1', url], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function page() {
  for (let i = 0; i < 80; i++) {
    try {
      const list = await (await fetch('http://127.0.0.1:9411/json/list')).json();
      const p = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
      if (p) return p;
    } catch {}
    await sleep(250);
  }
  throw new Error('未找到页面');
}
const p = await page();
const ws = new WebSocket(p.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let seq = 0; const pending = new Map(); const errors = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.method === 'Runtime.exceptionThrown') { const d=m.params.exceptionDetails; errors.push((d.exception?.description||d.text)+'\n'+ (d.stackTrace?.callFrames||[]).slice(0,6).map(function(f){return (f.functionName||'?')+'@'+f.lineNumber+':'+f.columnNumber;}).join('\n')); }
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
});
function cmd(method, params = {}) { return new Promise((r) => { const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })); }); }
async function ev(expr) {
  const r = await cmd('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
  return r.result?.result?.value;
}

let pass = 0, fail = 0;
function check(name, ok, extra = '') {
  if (ok) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, extra); }
}

await cmd('Runtime.enable');
await sleep(1800);

check('页面加载后默认无自定义规则', (await ev(`document.querySelectorAll('.rule[data-id^="c:"]').length`)) === 0);
check('整理记录面板存在', (await ev(`!!document.getElementById('historyBox')`)) === true);
check('初始整理记录为空', (await ev(`document.getElementById('historyCount').textContent`)) === '0 条');

// 打开加规则弹层，填入自定义条件
await ev(`document.getElementById('addBtn').click()`);
await sleep(100);
check('弹层含自定义规则表单', (await ev(`!!document.getElementById('crName')`)) === true);
await ev(`(function(){
  var set=function(id,v){var e=document.getElementById(id);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));};
  set('crName','临时图片'); set('crKw','海边'); set('crExt','png');
})()`);
await sleep(120);
const hitText = await ev(`document.getElementById('crHit').textContent`);
check('试算显示命中数量', /1 个图标会命中|个图标会命中/.test(hitText), hitText);
check('试算列出命中的文件名', hitText.includes('海边日落'), hitText);
check('建立按钮已启用', (await ev(`!document.getElementById('crSave').disabled`)) === true);

await ev(`document.getElementById('crSave').click()`);
await sleep(500);
check('自定义规则出现在左栏', (await ev(`document.querySelectorAll('.rule[data-id^="c:"]').length`)) === 1);
check('自定义规则名正确', (await ev(`document.querySelector('.rule[data-id^="c:"] .rule-name').textContent`)) === '临时图片');
check('自定义规则显示为标签图标', (await ev(`!!document.querySelector('.rule[data-id^="c:"] .rule-glyph svg')`)) === true);
check('组内图标命中自定义规则', (await ev(`Array.from(document.querySelectorAll('.icon')).some(function(e){return e.dataset.rule && e.dataset.rule.indexOf('c:')===0;})`)) === true);

// 编辑条件
await ev(`document.querySelector('.rule[data-id^="c:"] [data-edit]').click()`);
await sleep(200);
check('编辑态预填规则名', (await ev(`document.getElementById('crName').value`)) === '临时图片');
await ev(`(function(){var e=document.getElementById('crKw');e.value='海边, 项目';e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
await sleep(80);
await ev(`document.getElementById('crSave').click()`);
await sleep(500);
check('编辑后规则名保留', (await ev(`document.querySelector('.rule[data-id^="c:"] .rule-name').textContent`)) === '临时图片');

// 持久化：localStorage 里应有 customRules
const cfg = await ev(`localStorage.getItem('desksort.mock.config')`);
check('配置已落盘含自定义规则', !!cfg && cfg.includes('customRules') && cfg.includes('临时图片'), String(cfg).slice(0, 120));

// 执行一次整理，时间线应出现一条
await ev(`document.getElementById('ctaBtn').click()`);
await sleep(1200);
check('整理后时间线有 1 条', (await ev(`document.getElementById('historyCount').textContent`)) === '1 条');
check('时间线显示日期签', (await ev(`!!document.querySelector('.history-row .history-seal')`)) === true);
check('时间线显示回到这里按钮', (await ev(`!!document.querySelector('.history-row [data-back]')`)) === true);

// 回到那条记录：两步确认，第一次只进入确认态，再点一次才执行
await ev(`document.querySelector('.history-row [data-back]').click()`);
await sleep(150);
check('回到这里首次点击进入确认态不立即还原', (await ev(`(function(){var b=document.querySelector('.history-row [data-back]');return b.classList.contains('is-confirm') && b.textContent==='再点一次确认' && !document.getElementById('app').classList.contains('view-before');})()`)) === true);
await ev(`document.querySelector('.history-row [data-back]').click()`);
await sleep(1200);
check('还原后视图切到整理前', (await ev(`document.getElementById('app').classList.contains('view-before')`)) === true);
check('还原后仍保留 1 条记录', (await ev(`document.getElementById('historyCount').textContent`)) === '1 条');

// 移除自定义规则
await ev(`(function(){var r=document.querySelector('.rule[data-id^="c:"]');r.querySelector('.rule-toggle').click();})()`);
await sleep(120);
await ev(`document.querySelector('.rule[data-id^="c:"] [data-remove]').click()`);
await sleep(500);
check('自定义规则已移除', (await ev(`document.querySelectorAll('.rule[data-id^="c:"]').length`)) === 0);

// 清空记录同样两步确认
await ev(`document.getElementById('historyClear').click()`);
await sleep(150);
check('清空记录首次点击只进入确认态', (await ev(`(function(){var b=document.getElementById('historyClear');return b.classList.contains('is-confirm') && b.textContent==='再点一次确认' && document.getElementById('historyCount').textContent==='1 条';})()`)) === true);
await ev(`document.getElementById('historyClear').click()`);
await sleep(600);
check('再次点击才清空记录', (await ev(`document.getElementById('historyCount').textContent`)) === '0 条');

check('运行期间无 JS 异常', errors.length === 0, errors.join('\n'));
console.log(`\n${pass} PASS / ${fail} FAIL`);
ws.close(); chrome.kill();
process.exit(fail ? 1 : 0);
