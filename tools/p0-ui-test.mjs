// P0 回归：窗口/窄屏适配（P0-1）与主按钮状态语义（P0-2）
// 覆盖：1366×768 / 1280×720 / 1120×680 / 1024×720 / 940×520
//      CTA 可达可点、单栏整页滚动、空桌面/网格溢出禁用态、扫描与落位文案分离、进度线仅落位出现
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const pageUrl = 'E:/My software/桌序/app/index.html';
const outDir = 'E:/My software/桌序/tools/out/p0';
mkdirSync(outDir, { recursive: true });
const port = 9537;
const profile = join(tmpdir(), 'desksort_p0_' + Date.now());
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
  const fs = await import('node:fs');
  fs.writeFileSync(join(outDir, name), Buffer.from(r.result.data, 'base64'));
}
async function viewport(w, h) {
  await cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  await sl(200);
}
async function fresh() {
  await ev(`(function(){try{localStorage.clear();localStorage.setItem('desksort.pinHint','1');localStorage.setItem('desksort.onboardDone','1');}catch(e){}return 1})()`);
  await cmd('Page.reload', { ignoreCache: true });
  await sl(1200);
  for (let i = 0; i < 20; i++) {
    const ok = await ev(`(function(){var a=document.getElementById('app');return !!window.__mockInvoke && a && !a.classList.contains('is-busy') && document.querySelectorAll('.icon').length>0})()`);
    if (ok) break;
    await sl(150);
  }
}
const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok: !!ok, detail: detail == null ? '' : String(detail) });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail != null ? ' | ' + detail : ''));
}

await cmd('Page.enable'); await cmd('Runtime.enable');
await viewport(1480, 930);

// ── P0-1 · 多尺寸可达性 ─────────────────────────────────────────
const sizes = [[1366, 768], [1280, 720], [1120, 680], [1024, 720], [940, 520]];
for (const [w, h] of sizes) {
  await viewport(w, h);
  await fresh();
  const m = await ev(`(function(){
    var body=document.querySelector('.body'), cta=document.getElementById('ctaBtn');
    var cs=getComputedStyle(body), rp=getComputedStyle(document.querySelector('.rules-panel')), pp=getComputedStyle(document.querySelector('.preview-panel'));
    var c0=cta.getBoundingClientRect();
    function hit(){var b=cta.getBoundingClientRect();var x=b.left+b.width/2,y=b.top+b.height/2;if(y<0||y>innerHeight||x<0||x>innerWidth)return null;var el=document.elementFromPoint(x,y);return !!(el&&(el===cta||cta.contains(el)))}
    var initialHit=hit();
    body.scrollTop=body.scrollHeight;
    var c1=cta.getBoundingClientRect();
    var afterHit=hit();
    return {
      vw:innerWidth,vh:innerHeight,
      bodyDisplay:cs.display, bodyOverflowY:cs.overflowY,
      bodyScrollH:body.scrollHeight, bodyClientH:body.clientHeight, bodyScrollTop:body.scrollTop,
      rulesOverflow:rp.overflowY, pvOverflow:pp.overflowY,
      overflowX:document.documentElement.scrollWidth-innerWidth,
      ctaInitial:{top:c0.top,bottom:c0.bottom,h:c0.height,w:c0.width},
      ctaBottom:{top:c1.top,bottom:c1.bottom,h:c1.height,w:c1.width},
      initialHit:initialHit, afterHit:afterHit,
      ctaDisabled:cta.disabled
    };
  })()`);
  const single = w <= 1120;
  console.log(`[${w}x${h}]`, JSON.stringify(m));
  check(`${w}×${h} 无横向溢出`, m.overflowX <= 1, 'overflowX=' + m.overflowX);
  check(`${w}×${h} 主按钮尺寸正常`, m.ctaInitial.w > 90 && m.ctaInitial.h >= 40, m.ctaInitial.w + '×' + m.ctaInitial.h);
  if (single) {
    check(`${w}×${h} 进入单栏整页滚动`, m.bodyDisplay === 'flex' && m.bodyOverflowY === 'auto' && m.rulesOverflow === 'visible' && m.pvOverflow === 'visible', m.bodyDisplay + '/' + m.bodyOverflowY + '/' + m.rulesOverflow + '/' + m.pvOverflow);
    check(`${w}×${h} 整页可滚到底部`, m.bodyScrollH > m.bodyClientH && m.bodyScrollTop > 0, `scroll ${m.bodyScrollTop}/${m.bodyScrollH - m.bodyClientH}`);
    check(`${w}×${h} 底部时 CTA 完整在视口内`, m.ctaBottom.top >= 0 && m.ctaBottom.bottom <= m.vh + 1, `top=${m.ctaBottom.top.toFixed(1)} bottom=${m.ctaBottom.bottom.toFixed(1)} vh=${m.vh}`);
    check(`${w}×${h} 底部时 CTA 可命中`, m.afterHit === true);
    // 清空后再滚回顶部拍一张初始态
    await ev(`document.querySelector('.body').scrollTop=0`);
    await sl(120);
    await shot(`single_${w}x${h}_top.png`);
    await ev(`document.getElementById('ctaBtn').scrollIntoView({block:'center'})`);
    await sl(150);
    await shot(`single_${w}x${h}_cta.png`);
  } else {
    check(`${w}×${h} 双栏未进入单栏滚动`, m.bodyDisplay === 'grid' && m.rulesOverflow === 'auto' && m.pvOverflow === 'auto', m.bodyDisplay + '/' + m.rulesOverflow + '/' + m.pvOverflow);
    check(`${w}×${h} CTA 首屏可见`, m.initialHit === true, `top=${m.ctaInitial.top.toFixed(1)} bottom=${m.ctaInitial.bottom.toFixed(1)} vh=${m.vh}`);
    check(`${w}×${h} CTA 可点`, m.ctaDisabled === false && m.initialHit === true);
    await shot(`dual_${w}x${h}.png`);
  }
}

// ── P0-2 · 主按钮状态语义 ───────────────────────────────────────
await viewport(1280, 720);
await fresh();

// 1) 正在读取桌面（点「重新扫描」瞬间）：文案正确、无落位进度线
await ev(`document.getElementById('refreshBtn').click()`);
await sl(40);
const scanning = await ev(`(function(){var b=document.getElementById('ctaBtn');var cs=getComputedStyle(b);var af=getComputedStyle(b,'::after');return {text:b.textContent.trim(),cls:b.className,disabled:b.disabled,isBusy:document.getElementById('app').classList.contains('is-busy'),after:af.content,opacity:cs.opacity,cursor:cs.cursor}})()`);
console.log('[scanning]', JSON.stringify(scanning));
check('扫描中文案为「正在读取桌面…」', scanning.text === '正在读取桌面…', scanning.text);
check('扫描中不带落位进度线', !scanning.cls.includes('is-applying') && scanning.after === 'none', scanning.cls + ' after=' + scanning.after);
check('扫描中按钮禁用且标记忙碌', scanning.disabled === true && scanning.isBusy === true);
await sl(600);

// 2) 正在按规则落位：保留进度线
await ev(`document.getElementById('ctaBtn').click()`);
await sl(140);
const applying = await ev(`(function(){var b=document.getElementById('ctaBtn');var af=getComputedStyle(b,'::after');return {text:b.textContent.trim(),cls:b.className,disabled:b.disabled,after:af.content,bg:getComputedStyle(b).backgroundColor}})()`);
console.log('[applying]', JSON.stringify(applying));
check('落位中文案为「正在按规则落位…」', applying.text === '正在按规则落位…', applying.text);
check('落位中显示进度线', applying.cls.includes('is-applying') && applying.after !== 'none', applying.cls + ' after=' + applying.after);
await sl(1100);
const done = await ev(`(function(){var b=document.getElementById('ctaBtn');return {text:b.textContent.trim(),cls:b.className,disabled:b.disabled}})()`);
check('落位结束回到「已整理」', done.text === '已整理' && done.cls.includes('is-done') && done.disabled === true, JSON.stringify(done));

// 3) 空桌面：禁用态要弱化，不能像亮红可点按钮
await ev(`window.__mockSetDesktop({items:[],total:0})`);
await ev(`document.getElementById('refreshBtn').click()`);
await sl(550);
const empty = await ev(`(function(){var b=document.getElementById('ctaBtn');var cs=getComputedStyle(b);var af=getComputedStyle(b,'::after');return {text:b.textContent.trim(),disabled:b.disabled,bg:cs.backgroundColor,color:cs.color,border:cs.borderTopWidth+' '+cs.borderTopStyle,shadow:cs.boxShadow,cursor:cs.cursor,after:af.content}})()`);
console.log('[empty]', JSON.stringify(empty));
check('空桌面 CTA 禁用且文案保留', empty.disabled === true && empty.text === '就按这样整理', JSON.stringify(empty));
check('空桌面 CTA 退为纸底细边（非朱砂实底）', empty.bg !== 'rgb(191, 58, 27)' && empty.border.startsWith('1px') && empty.shadow === 'none', empty.bg + ' / ' + empty.border + ' / ' + empty.shadow);
check('空桌面 CTA 指针不是手型且无进度线', empty.cursor === 'default' && empty.after === 'none', empty.cursor + ' / ' + empty.after);
await shot('empty_cta.png');

// 4) 网格溢出：同样弱化，文案「网格放不下」
await ev(`window.__mockSetDesktop({items:JSON.parse(JSON.stringify(window.__MOCK_SCAN__.items)),total:35})`);
await sl(60);
await ev(`window.__mockSetDesktop({grid:{cw:93,ch:125,ox:0,oy:5,cols:2,rows:2}})`);
await ev(`document.getElementById('refreshBtn').click()`);
await sl(550);
const over = await ev(`(function(){var b=document.getElementById('ctaBtn');var cs=getComputedStyle(b);var af=getComputedStyle(b,'::after');return {text:b.textContent.trim(),disabled:b.disabled,bg:cs.backgroundColor,cursor:cs.cursor,after:af.content,shadow:cs.boxShadow,tip:document.querySelector('.state-tip .tip-title')?document.querySelector('.state-tip .tip-title').textContent:''}})()`);
console.log('[overflow]', JSON.stringify(over));
check('溢出 CTA 禁用并显示「网格放不下」', over.disabled === true && over.text === '网格放不下', JSON.stringify(over));
check('溢出 CTA 同样为弱化态', over.bg !== 'rgb(191, 58, 27)' && over.cursor === 'default' && over.shadow === 'none', over.bg + ' / ' + over.cursor + ' / ' + over.shadow);
check('溢出时预览仍有独立说明', over.tip === '网格放不下', over.tip);
await shot('overflow_cta.png');

check('页面脚本无未捕获异常', exceptions.length === 0, exceptions.join(' | '));

const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} passed`);
ws.close();
try { ch.kill(); } catch {}
process.exit(failed.length ? 1 : 0);
