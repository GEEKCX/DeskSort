import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const CHROME='C:/Program Files/Google/Chrome/Application/chrome.exe';
const port=9454; const profile=join(tmpdir(),'desksort_measure_'+Date.now());
const ch=spawn(CHROME,['--headless=new','--disable-gpu','--hide-scrollbars','--no-first-run',`--user-data-dir=${profile}`,`--remote-debugging-port=${port}`,'--window-size=1480,930','--force-device-scale-factor=1',pathToFileURL('E:/My software/桌序/tools/ui-review/proto/index.html').href],{stdio:'ignore'});
const sl=ms=>new Promise(r=>setTimeout(r,ms));
let p; for(let i=0;i<80&&!p;i++){try{const l=await(await fetch(`http://127.0.0.1:${port}/json/list`)).json();p=l.find(t=>t.type==='page'&&t.url.includes('index.html'));}catch{} if(!p)await sl(250);}
const ws=new WebSocket(p.webSocketDebuggerUrl); await new Promise(r=>ws.addEventListener('open',r));
let n=0;const pend=new Map(); ws.addEventListener('message',e=>{const m=JSON.parse(e.data); if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);}});
const cmd=(method,params={})=>new Promise(r=>{const id=++n;pend.set(id,r);ws.send(JSON.stringify({id,method,params}));});
const ev=async x=>(await cmd('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true})).result?.result?.value;
await sl(2000);
const m=await ev(`(function(){
  function r(sel){var e=document.querySelector(sel); if(!e) return null; var b=e.getBoundingClientRect(); return {x:Math.round(b.x),y:Math.round(b.y),w:Math.round(b.width),h:Math.round(b.height)};}
  var sur=r('#surface'), blk=r('.desk-block'), tile=r('.tile'), lbl=document.querySelector('.icon-label');
  var rules=[].slice.call(document.querySelectorAll('.rule'));
  return {
    viewport:[innerWidth,innerHeight],
    surface:sur, deskBlock:blk,
    blockWidthShare:+(blk.w/sur.w).toFixed(3),
    surfaceEmptySidePx:Math.round((sur.w-blk.w)/2),
    tile:tile, tilePx:+(tile.w).toFixed(1),
    labelFont: lbl? getComputedStyle(lbl).fontSize:null,
    labelSample: lbl? {text:lbl.textContent, cw:lbl.clientWidth, sw:lbl.scrollWidth}:null,
    truncatedLabels:[].filter.call(document.querySelectorAll('.icon-label'),function(e){return e.scrollWidth>e.clientWidth+0.5}).length,
    labelTotal:document.querySelectorAll('.icon-label').length,
    rules:rules.length,
    ruleRowH: rules[0]? Math.round(rules[0].getBoundingClientRect().height):null,
    panelScroll: (function(){var p=document.querySelector('.rules-panel'); return {sh:p.scrollHeight, ch:p.clientHeight, scrollable:p.scrollHeight>p.clientHeight+1}})(),
    fontSize:[['legend-hint','.legend-hint'],['legend-foot','.legend-foot'],['sub-headline','.sub-headline'],['history-label','.history-label'],['about-foot','.about-foot'],['zone-chip','.zone-chip'],['cta','.cta'],['pin','.pin'],['rule-name','.rule-name'],['rule-cap','.rule-cap'],['bar-note','.bar-note'],['theme-btn','.theme-btn']].map(function(a){var e=document.querySelector(a[1]); if(!e) return [a[0],null]; var cs=getComputedStyle(e); return [a[0],cs.fontSize,cs.width+'x'+cs.height];}),
    winctrlGap: (function(){var a=document.getElementById('aboutBtn').getBoundingClientRect(), b=document.getElementById('themeBtn').getBoundingClientRect(); return Math.round(b.x - (a.x+a.width));})()
  };
})()`);
console.log(JSON.stringify(m,null,2));
ws.close(); ch.kill();
