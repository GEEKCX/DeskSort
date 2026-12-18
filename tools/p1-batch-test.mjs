// P1 批次回归：图钉键盘化 / 自建规则弹层 / 上手提示回调 / 中文断行 / 短屏左栏 / 热区
// 覆盖 1480×930、1366×768、1280×720、1024×720；真实键盘事件走 CDP 输入通道。
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const pageUrl = 'E:/My software/桌序/app/index.html';
const outDir = 'E:/My software/桌序/tools/out/p1';
mkdirSync(outDir, { recursive: true });
const port = 9543;
const profile = join(tmpdir(), 'desksort_p1_' + Date.now());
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
    } catch (e) { }
    await sl(200);
  }
  throw new Error('page not found');
}
const p = await pg();
const ws = new WebSocket(p.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let seq = 0; const pend = new Map(); const exceptions = [];
ws.addEventListener('message', (m) => {
  const d = JSON.parse(m.data);
  if (d.method === 'Runtime.exceptionThrown') exceptions.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
  if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); }
});
async function cmd(method, params = {}) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return await new Promise((r) => pend.set(id, r));
}
async function ev(x) {
  const r = await cmd('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
  return r.result.result.value;
}
async function press(key, code, vk, modifiers = 0) {
  await cmd('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers });
  await cmd('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers });
  await sl(80);
}
async function shot(name) {
  const r = await cmd('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(outDir, name), Buffer.from(r.result.data, 'base64'));
}
async function viewport(w, h) {
  await cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  await sl(220);
}
async function fresh() {
  await ev(`(function(){try{localStorage.clear();localStorage.setItem('desksort.pinHint','1');localStorage.setItem('desksort.onboardDone','1');}catch(e){}return 1})()`);
  await cmd('Page.reload', { ignoreCache: true });
  await sl(1150);
  for (let i = 0; i < 20; i++) {
    const ok = await ev(`(function(){var a=document.getElementById('app');return !!window.__mockInvoke && a && !a.classList.contains('is-busy') && document.querySelectorAll('.icon').length>0})()`);
    if (ok) break;
    await sl(150);
  }
}
const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail != null ? ' | ' + detail : ''));
}

// 逐字符 Range 汇总行盒：用来抓中文「 orphan 单字 / 拆词」
const LINES = `(function(el){if(!el)return [];var w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),rects=[],n;while(n=w.nextNode()){for(var i=0;i<n.length;i++){if(/\\s/.test(n.data[i]))continue;var r=document.createRange();r.setStart(n,i);r.setEnd(n,i+1);var b=r.getBoundingClientRect();if(!b.width)continue;var L=rects.filter(function(x){return Math.abs(x.top-b.top)<3})[0];if(!L){L={top:b.top,left:b.left,right:b.right,chars:''};rects.push(L)}L.left=Math.min(L.left,b.left);L.right=Math.max(L.right,b.right);L.chars+=n.data[i]}}return rects.sort(function(a,b){return a.top-b.top}).map(function(L){return {t:L.chars,w:+(L.right-L.left).toFixed(1)}})})`;
function noOrphan(lines, minChars = 4) {
  return Array.isArray(lines) && lines.length > 0 && lines.every((l) => l.t.length >= minChars && l.w >= 32);
}

await cmd('Page.enable'); await cmd('Runtime.enable');

// ── P1-1 · 图钉进 roving tabindex，方向键 / 回车操作 ───────────────
await viewport(1480, 930);
await fresh();
const tabShape = await ev(`(function(){
  var f=[].slice.call(document.querySelectorAll('button,summary,input,[tabindex]')).filter(function(e){return !e.disabled&&e.tabIndex>=0&&e.offsetParent!==null});
  return {n:f.length,pins:f.filter(function(e){return e.classList.contains('pin')}).length,icons:f.filter(function(e){return e.classList.contains('icon')}).length,roving:[].slice.call(document.querySelectorAll('.icon[tabindex="0"]')).length,total:document.querySelectorAll('.icon').length};
})()`);
console.log('[tab shape]', JSON.stringify(tabShape));
check('Tab 序列不含任何图钉', tabShape.pins === 0, JSON.stringify(tabShape));
check('预览区只有一个图标 Tab 停靠点', tabShape.icons === 1 && tabShape.roving === 1 && tabShape.total > 30, JSON.stringify(tabShape));
check('Tab 停靠点总数从 81 降到 46', tabShape.n <= 48, 'n=' + tabShape.n);

await ev(`document.getElementById('tglAfter').focus()`);
await press('Tab', 'Tab', 9);
const onIcon = await ev(`(function(){var a=document.activeElement;var p=a.querySelector?a.querySelector('.pin'):null;return {cls:a.className,icon:a.classList.contains('icon'),visible:a.matches(':focus-visible'),pinOpacity:p?getComputedStyle(p).opacity:'',outline:p?getComputedStyle(a.querySelector('.tile')).outlineWidth:''}})()`);
console.log('[tab to icon]', JSON.stringify(onIcon));
check('Tab 从视图切换直接进入预览图标', onIcon.icon === true, JSON.stringify(onIcon));
check('键盘聚焦时图钉显形且瓦片有焦点环', onIcon.pinOpacity === '1' && onIcon.outline === '2px', JSON.stringify(onIcon));
await shot('tab_focus_icon.png');

const beforeArrow = await ev(`document.activeElement.dataset.id`);
await press('ArrowDown', 'ArrowDown', 40);
const afterArrow = await ev(`(function(){var a=document.activeElement;return {id:a.dataset.id,icon:a.classList.contains('icon'),roving:a.getAttribute('tabindex')}})()`);
console.log('[arrow]', JSON.stringify({ beforeArrow, afterArrow }));
check('方向键在图标间移动可视光标', afterArrow.icon && afterArrow.id !== beforeArrow && afterArrow.roving === '0', JSON.stringify(afterArrow));
await press('Enter', 'Enter', 13);
const pinnedNow = await ev(`(function(){var a=document.activeElement;return {pinned:a.classList.contains('is-pinned'),pressed:a.getAttribute('aria-pressed'),label:a.getAttribute('aria-label'),pulse:document.getElementById('live').textContent}})()`);
console.log('[enter pin]', JSON.stringify(pinnedNow));
check('回车切换固定并同步 aria-pressed / 播报', pinnedNow.pinned && pinnedNow.pressed === 'true' && /已把/.test(pinnedNow.label || '') === false && /已把/.test(pinnedNow.pulse), JSON.stringify(pinnedNow));
await shot('icon_keyboard_pinned.png');
await press(' ', 'Space', 32);
check('空格再次切换为松开', await ev(`document.activeElement.getAttribute('aria-pressed')==='false'`));
await press('Tab', 'Tab', 9);
const afterIconTab = await ev(`document.activeElement.classList.contains('legend-row')`);
check('Tab 离开预览后到图例，不再穿过图标', afterIconTab === true);

// ── P1-2 · 自建规则弹层语义与焦点 ──────────────────────────────────
await ev(`(function(){var b=document.getElementById('addBtn');b.focus();b.click();return 1})()`);
await sl(120);
const popSem = await ev(`(function(){var p=document.getElementById('pop'),b=document.getElementById('addBtn'),h=document.getElementById('crHit');return {role:p.getAttribute('role'),label:p.getAttribute('aria-label'),haspopup:b.getAttribute('aria-haspopup'),controls:b.getAttribute('aria-controls'),expanded:b.getAttribute('aria-expanded'),live:h&&h.getAttribute('aria-live'),status:h&&h.getAttribute('role')}})()`);
console.log('[pop semantics]', JSON.stringify(popSem));
check('弹层为 dialog 且触发按钮声明关联', popSem.role === 'dialog' && popSem.label === '自建规则' && popSem.haspopup === 'dialog' && popSem.controls === 'pop', JSON.stringify(popSem));
check('实时试算区可被读屏播报', popSem.live === 'polite' && popSem.status === 'status', JSON.stringify(popSem));
await ev(`(function(){var i=document.getElementById('crName');i.focus();i.value='海景';i.dispatchEvent(new Event('input',{bubbles:true}));var k=document.getElementById('crKw');k.value='海边';k.dispatchEvent(new Event('input',{bubbles:true}));return 1})()`);
await sl(80);
check('输入条件后试算区有命中反馈', /个图标会命中/.test(await ev(`document.getElementById('crHit').textContent`)));
await shot('pop_dialog.png');
await press('Escape', 'Escape', 27);
const popEsc = await ev(`({hidden:document.getElementById('pop').hidden,active:document.activeElement.id})`);
check('Esc 关闭弹层并把焦点还给触发按钮', popEsc.hidden === true && popEsc.active === 'addBtn', JSON.stringify(popEsc));

await ev(`document.getElementById('addBtn').click()`); await sl(100);
await ev(`(function(){var i=document.getElementById('crName');i.value='海景';i.dispatchEvent(new Event('input',{bubbles:true}));var k=document.getElementById('crKw');k.value='海边';k.dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('crSave').focus();return 1})()`);
await press('Tab', 'Tab', 9);
const popTab = await ev(`(function(){var a=document.activeElement;return {hidden:document.getElementById('pop').hidden,cls:(a.className||'').toString(),tag:a.tagName}})()`);
console.log('[pop tab]', JSON.stringify(popTab));
check('Tab 越过弹层末项时先收起弹层，再落到背后控件', popTab.hidden === true && !/pop|cr-/.test(popTab.cls) && popTab.tag !== 'BODY', JSON.stringify(popTab));

await ev(`document.getElementById('addBtn').click()`); await sl(100);
await ev(`(function(){var f=[].slice.call(document.querySelectorAll('#pop button,#pop input')).filter(function(e){return !e.disabled&&e.offsetParent!==null});f[0].focus();return 1})()`);
await press('Tab', 'Tab', 9, 8);
check('Shift+Tab 从弹层首项回到触发按钮', await ev(`document.getElementById('pop').hidden && document.activeElement.id==='addBtn'`));

await ev(`document.getElementById('addBtn').click()`); await sl(100);
await ev(`document.getElementById('crExt').focus();document.querySelector('.history-head').focus()`); await sl(80);
check('焦点离开弹层即自动收起', await ev(`document.getElementById('pop').hidden===true`));

await ev(`document.getElementById('addBtn').click()`); await sl(100);
await ev(`(function(){var i=document.getElementById('crName');i.value='海景';i.dispatchEvent(new Event('input',{bubbles:true}));var k=document.getElementById('crKw');k.value='海边';k.dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('crSave').click();return 1})()`); await sl(150);
const created = await ev(`(function(){var a=document.activeElement;return {hidden:document.getElementById('pop').hidden,toggle:a.classList.contains('rule-toggle'),name:a.closest('.rule')?a.closest('.rule').querySelector('.rule-name').textContent:''}})()`);
console.log('[pop created]', JSON.stringify(created));
check('建立规则后焦点落到新规则标题', created.hidden && created.toggle && created.name === '海景', JSON.stringify(created));
const linkHot = await ev(`(function(){var e=document.querySelector('.link-edit');if(!e)return null;var b=e.getBoundingClientRect();return {w:+b.width.toFixed(1),h:+b.height.toFixed(1)}})()`);
check('「编辑条件」热区 ≥24px', linkHot && linkHot.h >= 24 && linkHot.w >= 24, JSON.stringify(linkHot));
await ev(`(function(){document.querySelector('.link-edit').focus();document.querySelector('.link-edit').click();return 1})()`); await sl(100);
await press('Escape', 'Escape', 27);
check('编辑态 Esc 回到编辑入口', await ev(`(function(){var a=document.activeElement;return document.getElementById('pop').hidden && (a.className||'').toString().indexOf('link-edit')>=0})()`));

// ── P1-4 · 中文断行孤儿 ────────────────────────────────────────────
for (const [w, h] of [[1480, 930], [1366, 768], [1280, 720]]) {
  await viewport(w, h); await fresh();
  const hint = await ev(`${LINES}(document.querySelector('.legend-hint'))`);
  const foot = await ev(`${LINES}(document.querySelector('.legend-foot'))`);
  console.log(`[lines ${w}x${h}] hint`, JSON.stringify(hint), 'foot', JSON.stringify(foot));
  check(`${w}×${h} 图例提示不拆词`, hint.length === 1 && /联动高亮图标/.test(hint[0].t), JSON.stringify(hint));
  check(`${w}×${h} 图例脚注无单字孤儿`, noOrphan(foot, 4) && foot.length <= 4, JSON.stringify(foot));
  await ev(`document.getElementById('themeBtn').click()`); await sl(160);
  const themeFoot = await ev(`${LINES}(document.querySelector('.theme-pop-foot'))`);
  console.log(`[lines ${w}x${h}] theme`, JSON.stringify(themeFoot));
  check(`${w}×${h} 主题脚注不把「深浅色」拆开`, noOrphan(themeFoot, 5), JSON.stringify(themeFoot));
  if (w === 1280) await shot('theme_foot_1280.png');
  await ev(`document.getElementById('themeBtn').click()`);
}

// ── P1-5 · 短屏左栏 ────────────────────────────────────────────────
for (const [w, h] of [[1366, 768], [1280, 720]]) {
  await viewport(w, h); await fresh();
  const m = await ev(`(function(){var rp=document.querySelector('.rules-panel'),hd=document.querySelector('.history-head'),ft=document.querySelector('.rules-foot');var b=function(e){var x=e.getBoundingClientRect();return {t:x.top,b:x.bottom}};return {sh:rp.scrollHeight,ch:rp.clientHeight,head:b(hd),foot:b(ft),cls:rp.className,vh:innerHeight}})()`);
  console.log(`[rules ${w}x${h}]`, JSON.stringify(m));
  check(`${w}×${h} 左栏默认内容一屏看全`, m.sh <= m.ch + 1 && m.head.b <= m.vh && m.foot.b <= m.vh, JSON.stringify(m));
  check(`${w}×${h} 未滚动时不显示渐隐`, !/is-scrollable/.test(m.cls), m.cls);
  if (w === 1280) await shot('rules_compact_1280.png');
  await ev(`document.querySelector('.rule-toggle').click()`); await sl(160);
  const sc = await ev(`(function(){var rp=document.querySelector('.rules-panel');return {sh:rp.scrollHeight,ch:rp.clientHeight,cls:rp.className,op:getComputedStyle(rp,'::after').opacity}})()`);
  console.log(`[rules scroll ${w}x${h}]`, JSON.stringify(sc));
  check(`${w}×${h} 展开规则后滚动提示出现`, sc.sh > sc.ch && /is-scrollable/.test(sc.cls) && !/is-at-end/.test(sc.cls) && Number(sc.op) > 0.9, JSON.stringify(sc));
  await ev(`(function(){var rp=document.querySelector('.rules-panel');rp.scrollTop=rp.scrollHeight;return 1})()`); await sl(160);
  const end = await ev(`(function(){var rp=document.querySelector('.rules-panel');return {cls:rp.className,op:getComputedStyle(rp,'::after').opacity}})()`);
  check(`${w}×${h} 滚到底渐隐让位`, /is-at-end/.test(end.cls) && Number(end.op) < 0.1, JSON.stringify(end));
  if (w === 1280) await shot('rules_scroll_fade.png');
}

// ── P1-3 · 上手提示重新显示 ────────────────────────────────────────
for (const [w, h] of [[1280, 720], [1024, 720]]) {
  await viewport(w, h); await fresh();
  await ev(`document.getElementById('aboutBtn').click()`); await sl(180);
  await ev(`document.getElementById('aboutReonboard').click()`); await sl(220);
  const rb = await ev(`(function(){var ob=document.getElementById('onboard'),b=ob.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2,at=document.elementFromPoint(x,y);return {aboutHidden:document.getElementById('aboutMask').hidden,onboardHidden:ob.hidden,active:document.activeElement.id,top:+b.top.toFixed(1),bottom:+b.bottom.toFixed(1),hit:!!at&&(at===ob||ob.contains(at)),vh:innerHeight}})()`);
  console.log(`[reonboard ${w}x${h}]`, JSON.stringify(rb));
  check(`${w}×${h} 关于页先关闭且上手条回到可见处`, rb.aboutHidden && !rb.onboardHidden && rb.hit && rb.top >= 0 && rb.bottom <= rb.vh + 1, JSON.stringify(rb));
  check(`${w}×${h} 焦点交给上手条关闭按钮`, rb.active === 'onboardClose', rb.active);
  await shot(`reonboard_${w}x${h}.png`);
}

// ── P1-6 · 独立小热区 ──────────────────────────────────────────────
await viewport(1480, 930); await fresh();
const refresh = await ev(`(function(){var b=document.getElementById('refreshBtn').getBoundingClientRect();return {w:+b.width.toFixed(1),h:+b.height.toFixed(1)}})()`);
check('「重新扫描」热区 ≥24px', refresh.w >= 24 && refresh.h >= 24, JSON.stringify(refresh));
await ev(`document.getElementById('ctaBtn').click()`); await sl(1300);
await ev(`(function(){var t=document.querySelector('.rule-toggle');if(t)t.click();var h=document.getElementById('historyBox');if(h)h.open=true;return 1})()`); await sl(200);
// 「移除规则」只出现在可选/自建规则上：先加入「文本与笔记」并展开
await ev(`(function(){document.getElementById('addBtn').click();var b=document.querySelector('#pop [data-add="note"]');if(b)b.click();return 1})()`); await sl(160);
await ev(`(function(){var t=document.querySelector('.rule[data-id="note"] .rule-toggle');if(t)t.click();return 1})()`); await sl(160);
const clearHot = await ev(`(function(){var e=document.getElementById('historyClear');if(!e)return null;var b=e.getBoundingClientRect();return {w:+b.width.toFixed(1),h:+b.height.toFixed(1)}})()`);
check('「清空记录」热区 ≥24px', clearHot && clearHot.w >= 24 && clearHot.h >= 24, JSON.stringify(clearHot));
const dangerHot = await ev(`(function(){var e=document.querySelector('.link-danger');if(!e)return null;var b=e.getBoundingClientRect();return {w:+b.width.toFixed(1),h:+b.height.toFixed(1)}})()`);
check('「移除规则」热区 ≥24px', dangerHot && dangerHot.w >= 24 && dangerHot.h >= 24, JSON.stringify(dangerHot));
await ev(`document.getElementById('aboutBtn').click()`); await sl(180);
const aboutHot = await ev(`(function(){var e=document.getElementById('aboutReonboard'),s=document.querySelector('.about-fold>summary');var b=e.getBoundingClientRect(),c=s.getBoundingClientRect();return {btn:{w:+b.width.toFixed(1),h:+b.height.toFixed(1)},sum:{w:+c.width.toFixed(1),h:+c.height.toFixed(1)}}})()`);
check('关于页文字按钮与摘要热区 ≥24px', aboutHot.btn.h >= 24 && aboutHot.sum.h >= 24, JSON.stringify(aboutHot));
await shot('hit_targets_about.png');
await ev(`document.getElementById('aboutClose').click()`); await sl(100);
const small = await ev(`(function(){var out=[];document.querySelectorAll('button,summary,[role="button"]').forEach(function(e){var b=e.getBoundingClientRect();if(b.width<=0||b.height<=0||e.offsetParent===null)return;var c=(e.className||'').toString();if(/pin|switch/.test(c))return;if(b.width<24||b.height<24)out.push({t:(e.textContent||'').trim().slice(0,10),cls:c.slice(0,24),w:+b.width.toFixed(1),h:+b.height.toFixed(1)})});return out})()`);
console.log('[small targets]', JSON.stringify(small));
check('其余可见交互控件热区均 ≥24px', small.length === 0, JSON.stringify(small));
const pseudoHot = await ev(`(function(){var out={};['.pin','.switch'].forEach(function(s){var e=[].slice.call(document.querySelectorAll(s)).filter(function(x){return x.offsetParent!==null})[0]||document.querySelector(s);var p=getComputedStyle(e,'::before');var ex=Math.abs(parseFloat(p.top)||0);out[s]={w:e.offsetWidth+2*ex,h:e.offsetHeight+2*ex,content:p.content}});return out})()`);
console.log('[pseudo hot]', JSON.stringify(pseudoHot));
check('图钉与分组开关靠伪元素补足到 ≥24px', Object.values(pseudoHot).every((v) => v.w >= 24 && v.h >= 24), JSON.stringify(pseudoHot));

check('全程无未捕获脚本异常', exceptions.length === 0, exceptions.join(' | '));
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} passed`);
ws.close();
try { ch.kill(); } catch (e) { }
process.exit(failed.length ? 1 : 0);
