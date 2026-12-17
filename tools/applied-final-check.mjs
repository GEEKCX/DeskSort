import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeFileSync } from 'node:fs';
const CHROME='C:/Program Files/Google/Chrome/Application/chrome.exe';
const pageUrl='E:/My software/桌序/app/index.html';
const outDir='E:/My software/桌序/tools/out/applied_walk';
const port=9489; const profile=join(tmpdir(),'desksort_applied8_'+Date.now());
// 不隐藏滚动条，接近真实 WebView2 观感
const ch=spawn(CHROME,['--headless=new','--disable-gpu','--no-first-run',`--user-data-dir=${profile}`,`--remote-debugging-port=${port}`,'--window-size=1480,930','--force-device-scale-factor=1',pathToFileURL(pageUrl).href],{stdio:'ignore'});
const sl=ms=>new Promise(r=>setTimeout(r,ms));
async function pg(){for(let i=0;i<80;i++){try{const l=await(await fetch(`http://127.0.0.1:${port}/json/list`)).json();const p=l.find(t=>t.type==='page'&&t.url.includes('index.html'));if(p)return p;}catch{}await sl(250);}throw new Error('nf');}
const p=await pg(); const ws=new WebSocket(p.webSocketDebuggerUrl); await new Promise(r=>ws.addEventListener('open',r));
let n=0; const pend=new Map(); const ex=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data); if(m.method==='Runtime.exceptionThrown')ex.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text); if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);}});
const cmd=(method,params={})=>new Promise(r=>{const id=++n;pend.set(id,r);ws.send(JSON.stringify({id,method,params}));});
async function ev(x){const r=await cmd('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)throw new Error(r.result.exceptionDetails.exception?.description||r.result.exceptionDetails.text);return r.result?.result?.value;}
async function shot(name){const r=await cmd('Page.captureScreenshot',{format:'png'});writeFileSync(join(outDir,name),Buffer.from(r.result.data,'base64'));}
await cmd('Page.enable'); await cmd('Runtime.enable');
await cmd('Emulation.setDeviceMetricsOverride',{width:1480,height:930,deviceScaleFactor:1,mobile:false});
await ev(`(function(){try{localStorage.clear();localStorage.setItem('desksort.themeMode','pine');}catch(e){}return 1;})()`);
await cmd('Page.reload',{ignoreCache:true}); await sl(2600);
await ev(`document.getElementById('ctaBtn').click()`); await sl(1700);
await shot('70_final_focus_real_scrollbar.png');
await ev(`document.querySelector('[data-fit="fill"]').click()`); await sl(900);
await shot('71_final_fill_real_scrollbar.png');
console.log(JSON.stringify(await ev(`(function(){var v=document.getElementById('surfaceView');var r=v.getBoundingClientRect();return {sv:[Math.round(r.width),Math.round(r.height)],client:[v.clientWidth,v.clientHeight],scroll:[v.scrollWidth,v.scrollHeight],offsetRatio:(v.offsetWidth-v.clientWidth)};})()`)));
// 滚动后 hover 联动/标签提示无异常 + 记录开合
await ev(`document.getElementById('historyBox').querySelector('summary').click()`); await sl(400);
await shot('72_final_fill_history_open.png');
console.log('exceptions:', ex.length?ex:'none');
ws.close(); ch.kill(); process.exit(0);
