// P2 精修回归（正式版 app/）：完成态 CTA 降权、撤销提权、关于弹层 inert、
// 三类弹层互斥，以及两套主题下的对比度下限与运行时异常。
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const pageUrl = 'E:/My software/桌序/app/index.html';
const profile = join(tmpdir(), 'desksort_p2_prod_' + Date.now());
const port = 9473;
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
let n = 0; const pend = new Map(); const exceptions = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.method === 'Runtime.exceptionThrown') exceptions.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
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

await cmd('Page.enable'); await cmd('Runtime.enable'); await sl(3000);

// 页面内通用工具：把 token 转成 computed color，便于和元素实际样式逐字比较
await ev(`(function(){
  window.__p2 = {
    tokenColor: function(name){
      var d=document.createElement('div'); d.style.color='var('+name+')';
      document.body.appendChild(d); var c=getComputedStyle(d).color; d.remove(); return c;
    },
    rgb: function(s){
      var m=(s||'').match(/-?[0-9]+([.][0-9]+)?/g); if(!m) return [0,0,0];
      var a=m.slice(0,3).map(Number);
      if((s||'').trim().indexOf('color(srgb')===0) a=a.map(function(x){return Math.max(0,Math.min(255,x*255))});
      return a;
    },
    cr: function(a,b){
      function L(s){var v=window.__p2.rgb(s).map(function(x){x/=255;return x<=0.03928?x/12.92:Math.pow((x+0.055)/1.055,2.4)});return .2126*v[0]+.7152*v[1]+.0722*v[2]}
      var l1=L(a),l2=L(b); if(l1<l2){var t=l1;l1=l2;l2=t} return (l1+.05)/(l2+.05);
    }
  };
})()`);

// ── 1. 完成态 CTA 降权、撤销提权 ──────────────────────────────────────
await ev(`document.getElementById('ctaBtn').click()`); await sl(1700);
const cta = await ev(`(function(){
  var c=document.getElementById('ctaBtn'),u=document.getElementById('undoBtn'),cs=getComputedStyle(c),us=getComputedStyle(u);
  return {
    isDone:c.classList.contains('is-done'), disabled:c.disabled,
    text:c.textContent.trim(), bg:cs.backgroundColor, fg:cs.color, border:cs.borderTopWidth,
    surface:window.__p2.tokenColor('--surface'), sheet:window.__p2.tokenColor('--sheet'), ink:window.__p2.tokenColor('--ink'),
    undoColor:us.color, undoBg:us.backgroundColor, undoShadow:us.boxShadow, undoWeight:us.fontWeight,
    ver:window.__p2.tokenColor('--ver'), verDeep:window.__p2.tokenColor('--ver-deep'),
    note:document.getElementById('barNote').textContent.trim()
  };
})()`);
check('完成后进入 is-done 状态并禁用', cta.isDone && cta.disabled, JSON.stringify({ isDone: cta.isDone, disabled: cta.disabled }));
check('CTA 文案为「✓ 已整理」语义', cta.text.includes('已整理'), cta.text);
check('完成态是朱砂印泥色胶囊，不再是灰掉的纸底按钮', cta.bg !== cta.surface && cta.bg !== cta.sheet && parseFloat(cta.border) === 1, JSON.stringify({ bg: cta.bg, surface: cta.surface, border: cta.border }));
check('完成态文字用墨色', cta.fg === cta.ink, JSON.stringify({ fg: cta.fg, ink: cta.ink }));
check('撤销按钮提权为朱砂深色次级按钮（描边 + 加粗）', cta.undoColor === cta.verDeep && /inset/.test(cta.undoShadow) && Number(cta.undoWeight) >= 500, JSON.stringify({ undo: cta.undoColor, verDeep: cta.verDeep, shadow: cta.undoShadow, weight: cta.undoWeight }));
check('完成态提示给出下一步（再整理 / 撤销）', /撤销/.test(cta.note) && /再整理/.test(cta.note), cta.note);

// ── 2. 关于弹层 inert 与焦点 ──────────────────────────────────────────
const beforeAbout = await ev(`document.activeElement ? (document.activeElement.id || document.activeElement.tagName) : ''`);
await ev(`document.getElementById('aboutBtn').click()`); await sl(200);
check('关于打开时 #app 进入 inert', await ev(`document.getElementById('app').inert===true && document.getElementById('app').hasAttribute('inert')`));
check('焦点落在弹层内', await ev(`document.getElementById('aboutMask').contains(document.activeElement)`));
async function pressTab() {
  const base = { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 };
  await cmd('Input.dispatchKeyEvent', Object.assign({ type: 'keyDown' }, base));
  await cmd('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, base));
}
for (let i = 0; i < 12; i++) { await pressTab(); await sl(30); }
check('Tab 不会逃到底层规则/预览', await ev(`document.getElementById('aboutMask').contains(document.activeElement)`));
await ev(`document.getElementById('aboutClose').click()`); await sl(150);
check('关闭关于后解除 inert 并归还焦点', await ev(`!document.getElementById('app').inert && (document.activeElement.id || document.activeElement.tagName)==='${beforeAbout}'`), beforeAbout);

// ── 3. 三类弹层互斥 ──────────────────────────────────────────────────
await ev(`document.getElementById('addBtn').click()`);
await sl(180);
check('自建规则弹层打开时主题菜单关闭', await ev(`!document.getElementById('pop').hidden && document.getElementById('themePop').hidden`));
await ev(`document.getElementById('themeBtn').click()`); await sl(180);
check('打开主题菜单会收起自建规则弹层', await ev(`!document.getElementById('themePop').hidden && document.getElementById('pop').hidden`));
await ev(`document.getElementById('aboutBtn').click()`); await sl(180);
check('打开关于会收起主题菜单与自建规则弹层', await ev(`!document.getElementById('aboutMask').hidden && document.getElementById('themePop').hidden && document.getElementById('pop').hidden`));
await ev(`document.getElementById('aboutClose').click()`); await sl(120);

// ── 4. 两套主题下的对比度与完成态一致性 ──────────────────────────────
for (const mode of ['lamp', 'pine']) {
  await ev(`window.__desksortTheme.setMode('${mode}')`); await sl(250);
  const c = await ev(`(function(){
    var c=document.getElementById('ctaBtn'),u=document.getElementById('undoBtn'),cs=getComputedStyle(c),us=getComputedStyle(u);
    return {
      theme:document.documentElement.getAttribute('data-theme'),
      bg:cs.backgroundColor, fg:cs.color, surface:window.__p2.tokenColor('--surface'), ink:window.__p2.tokenColor('--ink'),
      undoBg:us.backgroundColor, undoFg:us.color,
      ctaText:window.__p2.cr(cs.color,cs.backgroundColor),
      undoText:window.__p2.cr(us.color,us.backgroundColor),
      ink2:window.__p2.cr(window.__p2.tokenColor('--ink-2'),window.__p2.tokenColor('--sheet'))
    };
  })()`);
  check(`${mode}：完成态墨字 + 朱砂浅底（非纸底）`, c.bg !== c.surface && c.fg === c.ink, JSON.stringify(c));
  check(`${mode}：完成态/撤销/说明文字对比度 ≥4.5`, Math.min(c.ctaText, c.undoText, c.ink2) >= 4.5, JSON.stringify({ cta: +c.ctaText.toFixed(2), undo: +c.undoText.toFixed(2), ink2: +c.ink2.toFixed(2) }));
}

check('无运行时异常', exceptions.length === 0, exceptions.join(' | '));
console.log(`RESULT ${pass}/${pass + fail}`);
ws.close(); ch.kill(); process.exit(fail ? 1 : 0);
