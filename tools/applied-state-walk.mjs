import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeFileSync, mkdirSync } from 'node:fs';
const CHROME='C:/Program Files/Google/Chrome/Application/chrome.exe';
const pageUrl='E:/My software/桌序/app/index.html';
const outDir='E:/My software/桌序/tools/out/applied_walk'; mkdirSync(outDir,{recursive:true});
const port=9491; const profile=join(tmpdir(),'desksort_applied6_'+Date.now());
const ch=spawn(CHROME,['--headless=new','--disable-gpu','--hide-scrollbars','--no-first-run',`--user-data-dir=${profile}`,`--remote-debugging-port=${port}`,'--window-size=1480,930','--force-device-scale-factor=1',pathToFileURL(pageUrl).href],{stdio:'ignore'});
const sl=ms=>new Promise(r=>setTimeout(r,ms));
async function pg(){for(let i=0;i<80;i++){try{const l=await(await fetch(`http://127.0.0.1:${port}/json/list`)).json();const p=l.find(t=>t.type==='page'&&t.url.includes('index.html'));if(p)return p;}catch{}await sl(250);}throw new Error('nf');}
const p=await pg(); const ws=new WebSocket(p.webSocketDebuggerUrl); await new Promise(r=>ws.addEventListener('open',r));
let n=0; const pend=new Map(); const ex=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data); if(m.method==='Runtime.exceptionThrown')ex.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text); if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')ex.push('console:'+m.params.args.map(a=>a.value).join(' ')); if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);}});
const cmd=(method,params={})=>new Promise(r=>{const id=++n;pend.set(id,r);ws.send(JSON.stringify({id,method,params}));});
async function ev(x){const r=await cmd('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)throw new Error(r.result.exceptionDetails.exception?.description||r.result.exceptionDetails.text);return r.result?.result?.value;}
async function shot(name,clip){const r=await cmd('Page.captureScreenshot',{format:'png',clip:clip?{...clip,scale:1}:undefined});writeFileSync(join(outDir,name),Buffer.from(r.result.data,'base64'));}
async function setMetrics(w,h){await cmd('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:false});}
const probe=`(function(){
  function R(sel){var el=document.querySelector(sel);if(!el)return null;var b=el.getBoundingClientRect();return [Math.round(b.x),Math.round(b.y),Math.round(b.width),Math.round(b.height)];}
  var sv=document.getElementById('surfaceView'); var pp=document.querySelector('.preview-panel');
  function cov(sel){var el=document.querySelector(sel); if(!el) return sel+':none'; var b=el.getBoundingClientRect(); if(b.bottom>innerHeight||b.top<0) return sel+' OFFSCREEN'; var t=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2); return sel+(el===t||el.contains(t)?' OK':' COVERED:'+(t&&(t.id||t.className)));}
  return {fit:(document.querySelector('[data-fit][aria-pressed="true"]')||{}).dataset.fit, canvas:R('#canvas'), svScroll:[sv.scrollHeight,sv.clientHeight,sv.scrollWidth,sv.clientWidth], panel:[pp.scrollHeight,pp.clientHeight], stamp:R('#stamp'), labelFs:getComputedStyle(document.querySelector('.icon-label')||document.body).fontSize, hide:document.getElementById('canvas').classList.contains('hide-labels'), cov:[cov('#undoBtn'),cov('#barNote'),cov('#ctaBtn'),cov('.strip-left'),cov('[data-fit="focus"]'),cov('[data-fit="fill"]')]};
})()`;
await cmd('Page.enable'); await cmd('Runtime.enable');

// A. 默认首开 → 整理 → 放大
await setMetrics(1480,930);
await ev(`(function(){try{localStorage.clear();localStorage.setItem('desksort.themeMode','pine');}catch(e){}return 1;})()`);
await cmd('Page.reload',{ignoreCache:true}); await sl(2600);
await ev(`document.getElementById('ctaBtn').click()`); await sl(1700);
await ev(`document.querySelector('[data-fit="fill"]').click()`); await sl(900);
console.log('A applied+fill', JSON.stringify(await ev(probe)));
await shot('50_applied_fill_1480.png');
await shot('51_applied_fill_bar.png',{x:360,y:690,width:1120,height:240});
// 滚到底看是否还看得见印章
await ev(`(function(){var v=document.getElementById('surfaceView');v.scrollTop=v.scrollHeight;return 1;})()`); await sl(300);
await shot('52_applied_fill_scrolled.png');
// 切回全览 + 记录展开
await ev(`document.querySelector('[data-fit="focus"]').click()`); await sl(700);
await ev(`document.getElementById('historyBox').querySelector('summary').click()`); await sl(500);
await shot('53_applied_focus_history.png');
await shot('54_applied_focus_left.png',{x:0,y:500,width:380,height:430});
await ev(`document.getElementById('historyBox').querySelector('summary').click()`); await sl(300);

// B. 最小窗口 1180×720 全览/放大
await setMetrics(1180,720); await sl(900);

await shot('55_min_1180x720_focus.png');
console.log('B1 1180x720 focus', JSON.stringify(await ev(probe)));
await ev(`document.querySelector('[data-fit="fill"]').click()`); await sl(900);
await shot('56_min_1180x720_fill.png');
console.log('B2 1180x720 fill', JSON.stringify(await ev(probe)));

// C. 首开带引导条 1480（新会话）
await setMetrics(1480,930); await sl(500);
await ev(`(function(){try{localStorage.clear();localStorage.setItem('desksort.themeMode','lamp');var raw=localStorage.getItem('desksort.mock.config');var cfg=raw?JSON.parse(raw):{};cfg.theme='lamp';localStorage.setItem('desksort.mock.config',JSON.stringify(cfg));}catch(e){}return 1;})()`);
await cmd('Page.reload',{ignoreCache:true}); await sl(2600);
await shot('57_lamp_onboard_initial.png');
console.log('C onboard initial', JSON.stringify(await ev(probe)));
await ev(`document.getElementById('ctaBtn').click()`); await sl(1700);
await shot('58_lamp_applied_onboard_gone.png');
console.log('C applied', JSON.stringify(await ev(probe)));
await ev(`document.querySelector('[data-fit="fill"]').click()`); await sl(900);
await shot('59_lamp_applied_fill.png');
console.log('C applied fill', JSON.stringify(await ev(probe)));
console.log('exceptions:', ex.length?ex:'none');
ws.close(); ch.kill(); process.exit(0);
