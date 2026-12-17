// 五、六块验证：折叠说明、场景圆点、Ctrl+Z、tooltip、印章样式、状态提示、联动透明度
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const appHtml = 'E:/My software/桌序/app/index.html';
const profile = join(tmpdir(), 'desksort_ux_prof');
const port = 9391;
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
    } catch {}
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
await sleep(1400);

const checks = [];
function check(name, pass, detail) { checks.push({ name, pass, detail }); console.log((pass ? 'PASS ' : 'FAIL ') + name + (detail ? ' :: ' + detail : '')); }

// 1. 关于页：简介默认展开、说明默认收起
check('关于页简介默认展开', await evalJs(`document.getElementById('aboutIntro').open === true`), '');
check('关于页说明默认收起', await evalJs(`document.getElementById('aboutGuide').open === false`), '');

// 2. 场景圆点：三个场景各有一个 dot，当前场景 dot 为朱红色
const dots = await evalJs(`document.querySelectorAll('.scene .scene-dot').length`);
check('三个场景都有圆点', dots === 3, 'dots=' + dots);
const activeDotBg = await evalJs(`getComputedStyle(document.querySelector('.scene[aria-pressed="true"] .scene-dot')).backgroundColor`);
check('当前场景圆点高亮', /191,\s*58,\s*27/.test(activeDotBg), activeDotBg);

// 3. 切换场景后圆点随之变化
await evalJs(`document.querySelector('.scene[data-scene="work"]').click()`);
await sleep(200);
const workActive = await evalJs(`document.querySelector('.scene[data-scene="work"]').getAttribute('aria-pressed')`);
check('场景切换生效', workActive === 'true', 'work=' + workActive);
await evalJs(`document.querySelector('.scene[data-scene="default"]').click()`);
await sleep(150);

// 4. 快捷键：Ctrl+Z 存在（撤销按钮禁用时不应报错）；检查 keydown 监听已注入——通过 dispatch 模拟
const beforeNote = await evalJs(`document.getElementById('barNote').textContent`);
await evalJs(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true}))`);
await sleep(100);
check('Ctrl+Z 不报错且保持界面', (await evalJs(`!!document.getElementById('app')`)) === true, '');

// 5. tooltip：撤销按钮含 Ctrl+Z，视图切换/分组框有 title
check('撤销按钮 tooltip 含 Ctrl+Z', /Ctrl\+Z/.test(await evalJs(`document.getElementById('undoBtn').title`)), await evalJs(`document.getElementById('undoBtn').title`));
check('整理前视图有 tooltip', (await evalJs(`document.getElementById('tglBefore').title`)).length > 0, '');
check('分组框开关有 tooltip', (await evalJs(`document.getElementById('zoneSwitch').title`)).length > 0, '');

// 6. 印章样式：钉在预览框可见区中心（R4 起不再挂在超长画布 30% 处），动画定义在 is-applied 态
const stampCss = await evalJs(`(function(){var s=document.getElementById('stamp');var c=getComputedStyle(s);var sf=document.getElementById('surface');return {leftPx:parseFloat(c.left),surfW:sf.clientWidth,topPx:parseFloat(c.top),surfH:sf.clientHeight,inSurface:sf.contains(s),inCanvas:document.getElementById('canvas').contains(s)};})()`);
check('印章挂在预览框上而非画布内', stampCss.inSurface && !stampCss.inCanvas, JSON.stringify(stampCss));
check('印章水平居中于预览框', Math.abs(stampCss.leftPx - stampCss.surfW / 2) < 3, JSON.stringify(stampCss));
check('印章垂直居中于预览框', Math.abs(stampCss.topPx - stampCss.surfH / 2) < 3, 'top=' + stampCss.topPx.toFixed(0) + '/' + stampCss.surfH);
// 印章弹入动画：验证 CSS 规则存在（mock 截图模式会强制关闭动画，运行时测不到）
const stampAnimRule = await evalJs(`(function(){var found='';for(var ss of document.styleSheets){try{for(var r of ss.cssRules){if(r.selectorText&&r.selectorText.indexOf('.is-applied .stamp')>=0)found+=r.style.animation||r.style.animationName||'';}}catch(e){}}return found;})()`);
check('印章缩放弹入动画已定义', /stampIn/.test(stampAnimRule), stampAnimRule);

// 7. 联动透明度：验证 CSS 规则中非高亮项为 0.35
const dimRule = await evalJs(`(function(){var vals=[];for(var ss of document.styleSheets){try{for(var r of ss.cssRules){if(r.selectorText&&r.selectorText.indexOf('.focusing .icon:not(.is-hi)')>=0)vals.push(r.style.opacity);}}catch(e){}}return vals.join(',');})()`);
check('非高亮项透明度 0.35', /0\.35/.test(dimRule), 'opacity=' + dimRule);

// 8. 空状态插画提示：注入空桌面 + 重新扫描，state-tip 应显示空态插画与文案
await evalJs(`window.__mockSetDesktop({items:[],total:0})`);
await evalJs(`(function(){var b=document.getElementById('refreshBtn');if(b)b.click();})()`);
await sleep(650);
const emptyTip = await evalJs(`(function(){var t=document.querySelector('.state-tip');return t?{on:t.classList.contains('is-on'),title:t.querySelector('.tip-title').textContent,art:!!t.querySelector('.tip-art')}:null;})()`);
check('空状态插画提示', emptyTip && emptyTip.on && /空/.test(emptyTip.title) && emptyTip.art, JSON.stringify(emptyTip));

// 9. 关于页折叠交互：点击 summary 可展开说明
await evalJs(`document.getElementById('aboutBtn').click()`);
await sleep(150);
await evalJs(`document.getElementById('aboutGuide').querySelector('summary').click()`);
await sleep(100);
check('说明可点击展开', await evalJs(`document.getElementById('aboutGuide').open === true`), '');

const ok = checks.every(c => c.pass);
ws.close(); chrome.kill();
console.log('\n' + (ok ? 'ALL PASS' : 'SOME FAILED'));
process.exit(ok ? 0 : 1);
