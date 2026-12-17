// 主题切换回归（正式版 app/）：切换、键盘、焦点、播报、配置持久化、跟随系统、
// 规则色缓存刷新、旧配置兼容，以及两套主题的对比度断言。
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const pageUrl = 'E:/My software/桌序/app/index.html';
const profile = join(tmpdir(), 'desksort_theme_prod_' + Date.now());
const port = 9461;
const ch = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, '--window-size=1480,930',
  '--force-device-scale-factor=1', pathToFileURL(pageUrl).href], { stdio: 'ignore' });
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
const exceptions = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') exceptions.push(m.params?.exceptionDetails?.text || 'exception');
});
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
async function reload() {
  await cmd('Page.reload');
  await sl(2000);
}
await cmd('Page.enable');
await cmd('Runtime.enable');
await sl(2200);

const CFG_KEY = `localStorage.getItem('desksort.mock.config')`;
const MIRROR = `localStorage.getItem('desksort.themeMode')`;

// ── 1. 首次打开：跟随系统 + 系统浅色 → 松烟 ─────────────────────────
check('默认模式 system、生效 pine', await ev(`document.documentElement.getAttribute('data-theme')==='pine' && window.__desksortTheme.getMode()==='system'`));
check('按钮显示当前主题「松烟」', await ev(`document.getElementById('themeLbl').textContent==='松烟' && document.getElementById('themeBtn').getAttribute('aria-expanded')==='false'`));
check('菜单初始隐藏', await ev(`document.getElementById('themePop').hidden===true`));
check('CSP 安全：页面无内联脚本，主题层为外部文件', await ev(`document.querySelectorAll('script:not([src])').length===0 && !!document.querySelector('link[href="theme.css"]') && !!document.querySelector('script[src="theme.js"]')`));

// ── 2. 打开菜单 ──────────────────────────────────────────────────────
await ev(`document.getElementById('themeBtn').click()`); await sl(200);
check('打开菜单：可见 + aria-expanded=true', await ev(`!document.getElementById('themePop').hidden && document.getElementById('themeBtn').getAttribute('aria-expanded')==='true'`));
check('四个模式、已选项为「跟随系统」', await ev(`(function(){var els=[].slice.call(document.querySelectorAll('.theme-opt'));var c=els.filter(function(e){return e.getAttribute('aria-checked')==='true'}).map(function(e){return e.dataset.mode});return els.length===4&&c.length===1&&c[0]==='system'})()`));
check('打开后焦点在已选项', await ev(`document.activeElement.classList.contains('theme-opt') && document.activeElement.dataset.mode==='system'`));
check('每项都有配色缩略 + 名称 + 说明 + 勾选位', await ev(`[].every.call(document.querySelectorAll('.theme-opt'),function(e){return e.querySelector('.sw')&&e.querySelector('strong')&&e.querySelector('small')&&e.querySelector('.tk')})`));
check('说明文字单行不折行', await ev(`[].every.call(document.querySelectorAll('.theme-opt small'),function(e){return e.getBoundingClientRect().height<19})`), await ev(`[].map.call(document.querySelectorAll('.theme-opt small'),function(e){return Math.round(e.getBoundingClientRect().height)}).join(',')`));

// ── 3. 键盘操作 ──────────────────────────────────────────────────────
await ev(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}))`); await sl(80);
check('ArrowDown 循环到第一项（松烟）', await ev(`document.activeElement.dataset.mode==='pine'`));
await ev(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true}))`); await sl(80);
check('ArrowUp 回绕到最后一项（跟随系统）', await ev(`document.activeElement.dataset.mode==='system'`));
await ev(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true}))`); await sl(80);
check('Home 跳到第一项', await ev(`document.activeElement.dataset.mode==='pine'`));
await ev(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true}))`); await sl(80);
check('End 跳到最后一项', await ev(`document.activeElement.dataset.mode==='system'`));
await ev(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); await sl(100);
check('Esc 关闭菜单并还焦点给按钮', await ev(`document.getElementById('themePop').hidden && document.activeElement===document.getElementById('themeBtn')`));

// 记录切换前的规则色缓存
const beforeSys = await ev(`document.querySelector('.rule').style.getPropertyValue('--rc')`);
const beforeBands = await ev(`[].map.call(document.querySelectorAll('.band'),function(e){return e.style.getPropertyValue('--rc')}).join('|')`);

// ── 4. 选择「青灯」 ──────────────────────────────────────────────────
await ev(`document.getElementById('themeBtn').click()`); await sl(160);
await ev(`document.querySelector('.theme-opt[data-mode="lamp"]').click()`); await sl(700);
check('选择青灯：data-theme=lamp / 模式 lamp / 镜像已写', await ev(`document.documentElement.getAttribute('data-theme')==='lamp' && window.__desksortTheme.getMode()==='lamp' && ${MIRROR}==='lamp'`));
check('选完菜单收起、焦点回到按钮', await ev(`document.getElementById('themePop').hidden && document.activeElement===document.getElementById('themeBtn') && document.getElementById('themeBtn').getAttribute('aria-expanded')==='false'`));
check('按钮文案与提示更新为青灯', await ev(`document.getElementById('themeLbl').textContent==='青灯' && /青灯/.test(document.getElementById('themeBtn').title)`));
check('读屏播报切换', await ev(`/青灯/.test(document.getElementById('live').textContent)`));
check('选择写入后端配置（DeskConfig.theme=lamp）', await ev(`(function(){try{return JSON.parse(${CFG_KEY}).theme==='lamp'}catch(e){return false}})()`));

// ── 5. 深色真实生效 ──────────────────────────────────────────────────
const tokens = await ev(`(function(){var cs=getComputedStyle(document.documentElement);return {paper:cs.getPropertyValue('--paper').trim(),ver:cs.getPropertyValue('--ver').trim(),ink:cs.getPropertyValue('--ink').trim(),scheme:cs.colorScheme,body:getComputedStyle(document.body).backgroundColor,legend:getComputedStyle(document.querySelector('.legend')).backgroundColor,surface:getComputedStyle(document.querySelector('.surface')).backgroundColor,pop:getComputedStyle(document.getElementById('themePop')).backgroundColor}})()`);
check('深色 token 生效', tokens.paper === '#0F1613' && tokens.ver === '#E26844' && tokens.ink === '#EAE7D6');
check('body / 图例 / 预览底 / 弹层都换成深色', tokens.body === 'rgb(15, 22, 19)' && tokens.legend === 'rgb(23, 33, 29)' && tokens.surface === 'rgb(10, 16, 14)' && tokens.pop === 'rgb(23, 33, 29)', [tokens.body, tokens.legend, tokens.surface, tokens.pop].join(' / '));
check('原生控件走 color-scheme: dark', tokens.scheme === 'dark', tokens.scheme);

// ── 6. 规则色缓存与预览 / 图例同步刷新 ──────────────────────────────
const afterSys = await ev(`document.querySelector('.rule').style.getPropertyValue('--rc')`);
const afterBands = await ev(`[].map.call(document.querySelectorAll('.band'),function(e){return e.style.getPropertyValue('--rc')}).join('|')`);
const afterDots = await ev(`[].map.call(document.querySelectorAll('.legend-dot'),function(e){return e.getAttribute('style')}).join('|')`);
check('左栏规则色缓存刷新（#6E7F73 → #8FA89A）', beforeSys.toLowerCase() === '#6e7f73' && afterSys.toLowerCase() === '#8fa89a', beforeSys + ' → ' + afterSys);
check('预览色带 --rc 同步换色', afterBands.includes('#8FA89A') && !afterBands.includes('#6E7F73') && beforeBands.includes('#6E7F73'));
check('图例色点同步换色', afterDots.includes('#8FA89A') && !afterDots.includes('#6E7F73'));

// ── 7. 再开菜单：已选项为青灯；外部点击关闭 ─────────────────────────
await ev(`document.getElementById('themeBtn').click()`); await sl(160);
check('再开菜单已选项为青灯', await ev(`document.querySelector('.theme-opt[aria-checked="true"]').dataset.mode==='lamp'`));
await ev(`document.querySelector('.preview-panel').dispatchEvent(new MouseEvent('mousedown',{bubbles:true}))`); await sl(120);
check('点外部关闭菜单', await ev(`document.getElementById('themePop').hidden`));

// ── 8. 刷新：配置与镜像都被记住，首帧即青灯 ──────────────────────────
await reload();
check('刷新后仍为青灯', await ev(`document.documentElement.getAttribute('data-theme')==='lamp' && document.getElementById('themeLbl').textContent==='青灯'`));
check('刷新后配置仍为 lamp', await ev(`(function(){try{return JSON.parse(${CFG_KEY}).theme==='lamp'}catch(e){return false}})()`));

// ── 8.5 果敢：蓝白红三色主题 ────────────────────────────────────────
await ev(`document.getElementById('themeBtn').click()`); await sl(160);
await ev(`document.querySelector('.theme-opt[data-mode="gallant"]').click()`); await sl(700);
check('选择果敢：data-theme=gallant / 模式 gallant / 镜像已写', await ev(`document.documentElement.getAttribute('data-theme')==='gallant' && window.__desksortTheme.getMode()==='gallant' && ${MIRROR}==='gallant'`));
check('按钮文案与提示更新为果敢', await ev(`document.getElementById('themeLbl').textContent==='果敢' && /果敢/.test(document.getElementById('themeBtn').title)`));
check('选择写入后端配置（DeskConfig.theme=gallant）', await ev(`(function(){try{return JSON.parse(${CFG_KEY}).theme==='gallant'}catch(e){return false}})()`));
const gt = await ev(`(function(){var cs=getComputedStyle(document.documentElement);return {paper:cs.getPropertyValue('--paper').trim(),ver:cs.getPropertyValue('--ver').trim(),ink:cs.getPropertyValue('--ink').trim(),scheme:cs.colorScheme,body:getComputedStyle(document.body).backgroundColor,surface:getComputedStyle(document.querySelector('.surface')).backgroundColor,rc:document.querySelector('.rule').style.getPropertyValue('--rc'),band:[].map.call(document.querySelectorAll('.band'),function(e){return e.style.getPropertyValue('--rc')}).join('|')}})()`);
check('果敢 token 生效（近白纸底 + 藏蓝墨 + 警示红点缀）', gt.paper === '#FFFFFF' && gt.ver === '#C8202B' && gt.ink === '#0E1A33', JSON.stringify({ paper: gt.paper, ver: gt.ver, ink: gt.ink }));
check('果敢为浅色：color-scheme light / 近白底', gt.scheme === 'light' && gt.body === 'rgb(255, 255, 255)' && gt.surface === 'rgb(228, 232, 238)', [gt.scheme, gt.body, gt.surface].join(' / '));
check('果敢切换后规则色缓存与预览色带同步换色', gt.rc.toLowerCase() === '#1f55b5' && gt.band.includes('#1F55B5'), gt.rc + ' / ' + gt.band.slice(0, 40));
await reload();
check('刷新后仍为果敢', await ev(`document.documentElement.getAttribute('data-theme')==='gallant' && document.getElementById('themeLbl').textContent==='果敢'`));
check('刷新后配置仍为 gallant', await ev(`(function(){try{return JSON.parse(${CFG_KEY}).theme==='gallant'}catch(e){return false}})()`));

// ── 9. 配置才是最终依据：镜像与配置冲突时按配置 ────────────────────
await ev(`(function(){var c=JSON.parse(${CFG_KEY});c.theme='pine';localStorage.setItem('desksort.mock.config',JSON.stringify(c));})()`);
await reload();
check('配置 pine 覆盖镜像（以配置为准）', await ev(`document.documentElement.getAttribute('data-theme')==='pine' && window.__desksortTheme.getMode()==='pine' && document.getElementById('themeLbl').textContent==='松烟'`));
check('镜像随配置校准为 pine', await ev(`${MIRROR}==='pine'`));

// ── 10. 旧配置没有 theme 字段：正常启动、回落到跟随系统 ─────────────
await ev(`localStorage.removeItem('desksort.themeMode'); localStorage.setItem('desksort.mock.config', JSON.stringify({scene:'work'}))`);
await reload();
check('旧配置无 theme 字段可正常读取（不报错、回落松烟）', await ev(`document.documentElement.getAttribute('data-theme')==='pine' && window.__desksortTheme.getMode()==='system' && document.getElementById('themeLbl').textContent==='松烟'`));
check('未知主题值不破坏页面', await ev(`(function(){localStorage.setItem('desksort.mock.config', JSON.stringify({theme:'neon'})); return true})()`));
await reload();
check('未知 theme 仍有合法生效主题', await ev(`['pine','lamp','gallant'].indexOf(document.documentElement.getAttribute('data-theme'))>=0 && document.getElementById('themeLbl').textContent.length>0`));

// 恢复干净状态
await ev(`localStorage.removeItem('desksort.mock.config'); localStorage.removeItem('desksort.themeMode')`);
await reload();
check('清空后回到默认跟随系统 / 松烟', await ev(`document.documentElement.getAttribute('data-theme')==='pine' && window.__desksortTheme.getMode()==='system'`));

// ── 11. 跟随系统实时联动 ─────────────────────────────────────────────
await cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }); await sl(350);
check('系统转深色 → 自动切青灯', await ev(`document.documentElement.getAttribute('data-theme')==='lamp' && document.getElementById('themeLbl').textContent==='青灯' && window.__desksortTheme.getMode()==='system'`));
await cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] }); await sl(350);
check('系统转浅色 → 自动回松烟', await ev(`document.documentElement.getAttribute('data-theme')==='pine' && document.getElementById('themeLbl').textContent==='松烟'`));

// 手动选定后不受系统深浅影响
await ev(`window.__desksortTheme.setMode('pine')`); await sl(600);
await cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }); await sl(350);
check('手动选松烟后，系统转深色不覆盖用户选择', await ev(`window.__desksortTheme.getMode()==='pine' && document.documentElement.getAttribute('data-theme')==='pine'`));
await cmd('Emulation.setEmulatedMedia', { features: [] }); await sl(250);

// ── 12. Tab 离开菜单时收起 ───────────────────────────────────────────
await ev(`document.getElementById('themeBtn').click()`); await sl(160);
await ev(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true}))`); await sl(120);
check('Tab 离开菜单自动收起', await ev(`document.getElementById('themePop').hidden===true`));

// ── 13. 对比度（token 与渲染后的小字） ───────────────────────────────
const contrast = await ev(`(function(){
  function rgb(h){h=h.replace('#','');return [0,2,4].map(function(i){return parseInt(h.substr(i,2),16)/255})}
  function lum(v){return 0.2126*v[0]+0.7152*v[1]+0.0722*v[2]}
  function lin(v){return v.map(function(x){return x<=0.03928?x/12.92:Math.pow((x+0.055)/1.055,2.4)})}
  function cr(a,b){var l1=lum(lin(rgb(a))),l2=lum(lin(rgb(b)));if(l1<l2){var t=l1;l1=l2;l2=t}return (l1+0.05)/(l2+0.05)}
  function toHex(n){var s=Math.round(n).toString(16);return s.length<2?'0'+s:s}
  function mix(a,b,t){var A=rgb(a),B=rgb(b);return '#'+A.map(function(x,i){return toHex((x*t+B[i]*(1-t))*255)}).join('')}
  function parseHexToRgb(v){var m=v.trim().match(/^#?([0-9a-f]{6})$/i); if(m)return m[1].toLowerCase()}
  var out={};
  ['pine','lamp','gallant'].forEach(function(t){
    document.documentElement.setAttribute('data-theme',t);
    var cs=getComputedStyle(document.documentElement);
    function g(k){return cs.getPropertyValue(k).trim()}
    var rcKeys=['sys','folder','app','doc','media','pack','other','note','data','custom'];
    var subs=rcKeys.map(function(k){return cr(mix(g('--r-'+k),g('--ink'),0.6),g('--sheet'))});
    out[t]={
      ink:cr(g('--ink'),g('--paper')),
      ink2:cr(g('--ink-2'),g('--sheet')),
      ver:cr(g('--ver'),g('--paper')),
      onInk:cr(g('--on-ink'),g('--ink')),
      onVer:cr(g('--on-ver'),g('--ver')),
      subMinSheet:Math.min.apply(null,subs),
      subMinPaper:Math.min.apply(null,rcKeys.map(function(k){return cr(mix(g('--r-'+k),g('--ink'),0.6),g('--paper'))}))
    };
  });
  return out;
})()`);
let minC = 99;
for (const t of Object.keys(contrast)) for (const k of Object.keys(contrast[t])) minC = Math.min(minC, contrast[t][k]);
check('三套主题关键文字对比度 ≥ 4.5（含 10 个分类色小字）', minC >= 4.5, JSON.stringify(contrast, (k, v) => typeof v === 'number' ? Math.round(v * 100) / 100 : v));

// 渲染后的 .sub-headline 实际字号与颜色
const sub = await ev(`(function(){
  document.documentElement.setAttribute('data-theme','pine');
  var el=document.querySelector('.sub-headline');
  if(!el) return {missing:true};
  var fs=getComputedStyle(el).fontSize;
  var col=getComputedStyle(el).color;
  var c=document.createElement('canvas'); c.width=c.height=1; var x=c.getContext('2d');
  function px(css){x.clearRect(0,0,1,1); x.fillStyle='#000'; x.fillStyle=css; x.fillRect(0,0,1,1); var d=x.getImageData(0,0,1,1).data; return [d[0],d[1],d[2]];}
  var a=px(col);
  document.documentElement.setAttribute('data-theme','lamp');
  var colD=getComputedStyle(el).color; var b=px(colD);
  document.documentElement.setAttribute('data-theme','pine');
  return {fs:fs, light:a, dark:b};
})()`);
function lumRgb(rgb) { const v = rgb.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; }
function crRgb(a, b) { let l1 = lumRgb(a), l2 = lumRgb(b); if (l1 < l2) [l1, l2] = [l2, l1]; return (l1 + 0.05) / (l2 + 0.05); }
check('.sub-headline 字号为 12px', sub && sub.fs === '12px', sub && sub.fs);
const subLight = sub && !sub.missing ? crRgb(sub.light, [250, 251, 245]) : 0;
const subDark = sub && !sub.missing ? crRgb(sub.dark, [23, 33, 29]) : 0;
check('浅色 .sub-headline 对比度 ≥ 4.5', subLight >= 4.5, sub ? subLight.toFixed(2) + ' rgb=' + JSON.stringify(sub.light) : 'missing');
check('深色 .sub-headline 对比度 ≥ 4.5', subDark >= 4.5, sub ? subDark.toFixed(2) + ' rgb=' + JSON.stringify(sub.dark) : 'missing');

check('运行期间没有未捕获的脚本异常', exceptions.length === 0, exceptions.slice(0, 3).join(' | '));

console.log(`\n==== ${pass} passed, ${fail} failed ====`);
ws.close(); ch.kill(); process.exit(fail ? 1 : 0);
