// 主题原型回归：切换、键盘、持久化、跟随系统、规则色缓存刷新、对比度
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const proto = 'E:/My software/桌序/tools/ui-review/proto/index.html';
const profile = join(tmpdir(), 'desksort_theme_test_' + Date.now());
const port = 9452;
const ch = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, '--window-size=1480,930',
  '--force-device-scale-factor=1', pathToFileURL(proto).href], { stdio: 'ignore' });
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
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
  return r.result?.result?.value;
}
let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) pass++; else fail++;
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && detail !== '' ? ' :: ' + detail : ''));
}
await cmd('Page.enable'); await sl(1900);

// 1. 首次打开（跟随系统 + 系统浅色 → 松烟）
check('默认模式 system、生效 pine', await ev(`document.documentElement.getAttribute('data-theme')==='pine' && window.__desksortTheme.getMode()==='system'`));
check('按钮显示当前主题「松烟」', await ev(`document.getElementById('themeLbl').textContent==='松烟' && document.getElementById('themeBtn').getAttribute('aria-expanded')==='false'`));
check('菜单初始隐藏', await ev(`document.getElementById('themePop').hidden===true`));

// 2. 打开菜单：焦点落到已选项
await ev(`document.getElementById('themeBtn').click()`); await sl(200);
check('打开菜单：可见 + aria-expanded=true', await ev(`!document.getElementById('themePop').hidden && document.getElementById('themeBtn').getAttribute('aria-expanded')==='true'`));
check('三个模式、已选项为「跟随系统」', await ev(`(function(){var els=[].slice.call(document.querySelectorAll('.theme-opt'));var c=els.filter(function(e){return e.getAttribute('aria-checked')==='true'}).map(function(e){return e.dataset.mode});return els.length===3&&c.length===1&&c[0]==='system'})()`));
check('打开后焦点在已选项', await ev(`document.activeElement.classList.contains('theme-opt') && document.activeElement.dataset.mode==='system'`));
check('每项都有配色缩略 + 名称 + 勾选位', await ev(`[].every.call(document.querySelectorAll('.theme-opt'),function(e){return e.querySelector('.sw')&&e.querySelector('strong')&&e.querySelector('small')&&e.querySelector('.tk')})`));
check('菜单副标题不折行', await ev(`[].every.call(document.querySelectorAll('.theme-opt small'),function(e){return e.getBoundingClientRect().height<19})`), await ev(`[].map.call(document.querySelectorAll('.theme-opt small'),function(e){return Math.round(e.getBoundingClientRect().height)}).join(',')`));

// 3. 键盘：ArrowDown 循环、Esc 关闭并还焦点
await ev(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}))`); await sl(80);
check('ArrowDown 循环到第一项（松烟）', await ev(`document.activeElement.dataset.mode==='pine'`));
await ev(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); await sl(100);
check('Esc 关闭菜单并还焦点给按钮', await ev(`document.getElementById('themePop').hidden && document.activeElement===document.getElementById('themeBtn')`));

// 记录切换前的规则色缓存
const beforeSys = await ev(`document.querySelector('.rule').style.getPropertyValue('--rc')`);
const beforeBands = await ev(`[].map.call(document.querySelectorAll('.band'),function(e){return e.style.getPropertyValue('--rc')}).join('|')`);

// 4. 点选「青灯」
await ev(`document.getElementById('themeBtn').click()`); await sl(160);
await ev(`document.querySelector('.theme-opt[data-mode="lamp"]').click()`); await sl(380);
check('选择青灯：data-theme=lamp / 模式 lamp / 已记到 localStorage', await ev(`document.documentElement.getAttribute('data-theme')==='lamp' && window.__desksortTheme.getMode()==='lamp' && localStorage.getItem('desksort.themeMode')==='lamp'`));
check('选完菜单收起、焦点回到按钮', await ev(`document.getElementById('themePop').hidden && document.activeElement===document.getElementById('themeBtn') && document.getElementById('themeBtn').getAttribute('aria-expanded')==='false'`));
check('按钮文案与提示更新为青灯', await ev(`document.getElementById('themeLbl').textContent==='青灯' && /青灯/.test(document.getElementById('themeBtn').title)`));
check('读屏播报切换', await ev(`/青灯/.test(document.getElementById('live').textContent)`));

// 5. 深色真实生效
const tokens = await ev(`(function(){var cs=getComputedStyle(document.documentElement);return {paper:cs.getPropertyValue('--paper').trim(),ver:cs.getPropertyValue('--ver').trim(),ink:cs.getPropertyValue('--ink').trim(),scheme:cs.colorScheme,body:getComputedStyle(document.body).backgroundColor,legend:getComputedStyle(document.querySelector('.legend')).backgroundColor,surface:getComputedStyle(document.querySelector('.surface')).backgroundColor,pop:getComputedStyle(document.getElementById('themePop')).backgroundColor}})()`);
check('深色 token 生效', tokens.paper === '#0F1613' && tokens.ver === '#E26844' && tokens.ink === '#EAE7D6', JSON.stringify(tokens));
check('body / 图例 / 预览底 / 弹层都换成深色', tokens.body === 'rgb(15, 22, 19)' && tokens.legend === 'rgb(23, 33, 29)' && tokens.surface === 'rgb(10, 16, 14)' && tokens.pop === 'rgb(23, 33, 29)', [tokens.body, tokens.legend, tokens.surface].join(' / '));
check('原生控件走 color-scheme: dark', tokens.scheme === 'dark', tokens.scheme);

// 6. 规则色缓存与预览色带同步刷新
const afterSys = await ev(`document.querySelector('.rule').style.getPropertyValue('--rc')`);
const afterBands = await ev(`[].map.call(document.querySelectorAll('.band'),function(e){return e.style.getPropertyValue('--rc')}).join('|')`);
check('左栏规则色缓存刷新（#6E7F73 → #8FA89A）', beforeSys.toLowerCase() === '#6e7f73' && afterSys.toLowerCase() === '#8fa89a', beforeSys + ' → ' + afterSys);
check('预览色带 --rc 同步换色', afterBands.includes('#8FA89A') && !afterBands.includes('#6E7F73') && beforeBands.includes('#6E7F73'), 'before 有旧色=' + beforeBands.includes('#6E7F73') + ' after 有新色=' + afterBands.includes('#8FA89A'));

// 7. 再开菜单：已选项为青灯；外部点击关闭
await ev(`document.getElementById('themeBtn').click()`); await sl(160);
check('再开菜单已选项为青灯', await ev(`document.querySelector('.theme-opt[aria-checked="true"]').dataset.mode==='lamp'`));
await ev(`document.querySelector('.preview-panel').dispatchEvent(new MouseEvent('mousedown',{bubbles:true}))`); await sl(120);
check('点外部关闭菜单且不还焦点', await ev(`document.getElementById('themePop').hidden`));

// 8. 刷新后持久化、无闪回
await cmd('Page.reload'); await sl(1800);
check('刷新后仍为青灯（无闪回松烟）', await ev(`document.documentElement.getAttribute('data-theme')==='lamp' && document.getElementById('themeLbl').textContent==='青灯'`));

// 9. 跟随系统：随 prefers-color-scheme 实时切换
await ev(`document.getElementById('themeBtn').click()`); await sl(160);
await ev(`document.querySelector('.theme-opt[data-mode="system"]').click()`); await sl(300);
check('选跟随系统（当前系统浅色 → 松烟）', await ev(`window.__desksortTheme.getMode()==='system' && document.documentElement.getAttribute('data-theme')==='pine' && document.getElementById('themeLbl').textContent==='松烟'`));
await cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }); await sl(350);
check('系统转深色 → 自动切青灯', await ev(`document.documentElement.getAttribute('data-theme')==='lamp' && document.getElementById('themeLbl').textContent==='青灯' && window.__desksortTheme.getMode()==='system'`));
await cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] }); await sl(350);
check('系统转浅色 → 自动回松烟', await ev(`document.documentElement.getAttribute('data-theme')==='pine' && document.getElementById('themeLbl').textContent==='松烟'`));

// 10. Tab 离开菜单时关闭
await ev(`document.getElementById('themeBtn').click()`); await sl(160);
await ev(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true}))`); await sl(120);
check('Tab 离开菜单自动收起', await ev(`document.getElementById('themePop').hidden===true`));

// 11. 两套主题对比度复核（token 层）
const contrast = await ev(`(function(){
  function rgb(h){h=h.replace('#','');return [0,2,4].map(function(i){return parseInt(h.substr(i,2),16)/255})}
  function lum(h){var v=rgb(h).map(function(x){return x<=0.03928?x/12.92:Math.pow((x+0.055)/1.055,2.4)});return 0.2126*v[0]+0.7152*v[1]+0.0722*v[2]}
  function cr(a,b){var l1=lum(a),l2=lum(b);if(l1<l2){var t=l1;l1=l2;l2=t}return (l1+0.05)/(l2+0.05)}
  var out={};
  ['pine','lamp'].forEach(function(t){
    document.documentElement.setAttribute('data-theme',t);
    var cs=getComputedStyle(document.documentElement);
    function g(k){return cs.getPropertyValue(k).trim()}
    out[t]={ink:cr(g('--ink'),g('--paper')),ink2:cr(g('--ink-2'),g('--sheet')),ver:cr(g('--ver'),g('--paper')),onInk:cr(g('--on-ink'),g('--ink')),onVer:cr(g('--on-ver'),g('--ver'))};
  });
  return out;
})()`);
const minC = Math.min(...Object.values(contrast).flatMap((o) => Object.values(o)));
check('两套主题关键文字对比度 ≥ 4.5', minC >= 4.5, JSON.stringify(contrast, (k, v) => typeof v === 'number' ? Math.round(v * 100) / 100 : v));

console.log(`\n==== ${pass} passed, ${fail} failed ====`);
ws.close(); ch.kill(); process.exit(fail ? 1 : 0);
