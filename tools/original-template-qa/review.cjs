'use strict';
const fs = require('node:fs');
const path = require('node:path');

// All assets stay beside the existing kit. A file URL works without a server.
function writeReview(report, kit, outputDir) {
  if (report.schema !== 1 || !Array.isArray(report.cards) || !report.cards.length) throw new Error('Expected a nonempty schema 1 review report');
  if (![kit, outputDir].every(p => path.isAbsolute(p))) throw new Error('Expected absolute kit and output paths');
  const seen = new Set();
  function link(file) {
    if (!path.isAbsolute(file)) throw new Error('Expected an absolute asset path');
    const rel = path.relative(outputDir, file);
    if (!rel || path.isAbsolute(rel)) throw new Error('Assets must be reachable by relative paths');
    return './' + rel.split(path.sep).map(encodeURIComponent).join('/');
  }
  const cards = report.cards.map(({id, findings, portrait, reference, fingerprint}) => {
    if (typeof id !== 'string' || !id || /[\\/\x00-\x1f]/.test(id) || id === '.' || id === '..' || seen.has(id))
      throw new Error('Invalid or duplicate card ID');
    seen.add(id);
    const issues = [...new Set([...(findings || []), ...(portrait.findings || [])].map(String))];
    const flags = issues.length > 0 || portrait.status !== 'ok' || !reference;
    return {id, fingerprint, issues, flags, status:portrait.status,
      images:[reference ? link(reference) : null, ...['display','hd'].map(dir => link(path.join(kit, dir, id + '.webp')))]};
  });
  const json = JSON.stringify({cards, batchFingerprint:report.batchFingerprint})
    .replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  fs.mkdirSync(outputDir, {recursive:true});
  fs.writeFileSync(path.join(outputDir, 'review.html'), page.replace('/*DATA*/', () => json), 'utf8');
}
module.exports = {writeReview};

const page = String.raw`<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; connect-src 'none'">
<title>Original Template · Card review</title>
<style>
*{box-sizing:border-box}
:root{color-scheme:dark;--gold:#ffce67;--dim:#b8c4ce;--line:#37424e;--bg:#10151b;--panel:#1b242f}
body{margin:auto;max-width:1600px;background:var(--bg);color:#f5f7fb;font:15px/1.45 system-ui,sans-serif;padding:18px clamp(14px,3vw,44px) 36px}
h1,h2,p,figure{margin:0}h1{font-size:clamp(20px,2.5vw,30px);letter-spacing:-.6px}h2{font-size:clamp(17px,2vw,24px);overflow-wrap:anywhere}
small,.dim{color:var(--dim)}.tag,figcaption{font-weight:750;font-size:12px;color:var(--gold);letter-spacing:1.5px;text-transform:uppercase}
.flex,header,nav,footer{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
header{padding-bottom:16px;border-bottom:1px solid var(--line)}.grow{flex:1 1 auto;min-width:0}
button,input,select,textarea{font:inherit;color:inherit;background:var(--panel);border:1px solid #4c5866;border-radius:7px;padding:9px 11px;max-width:100%}
button,select,label{cursor:pointer}button{font-weight:600}button:hover{border-color:var(--gold)}:focus-visible{outline:3px solid #9cd6ff;outline-offset:2px}
button:disabled{cursor:default;opacity:.48}button.primary{color:#191c21;background:var(--gold);border-color:var(--gold)}
input[type=checkbox]{width:20px;height:20px;accent-color:var(--gold);flex-shrink:0}
nav{margin:16px 0}#search{flex:1 1 9em;width:9em}#pick{flex:2 1 18em;width:18em}#progress{font-variant-numeric:tabular-nums;font-weight:700}
#issues{color:var(--gold);overflow-wrap:anywhere;margin-top:5px}
#gallery{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:clamp(6px,1.5vw,24px);margin:14px 0}
figcaption{margin-bottom:7px}.picture{display:grid;place-items:center;width:100%;height:clamp(270px,51vh,680px);padding:0;overflow:hidden;background:#0a0d11;border-color:var(--line);cursor:zoom-in}
.picture img{width:100%;height:100%;min-height:0;min-width:0;object-fit:contain;display:block}
.picture span{padding:12px;color:var(--dim);font-size:14px}figure>button:last-child{width:100%;padding:7px 3px;margin-top:7px;font-size:14px}
#checks{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px}
#checks label{display:flex;gap:7px;align-items:center;border:1px solid var(--line);border-radius:7px;padding:9px;background:var(--panel)}
#checks small{display:block}#checks label:has(:checked){border-color:#82cca4}
#noteLabel{display:block;margin:14px 0 5px;font-weight:bold}textarea{width:100%;resize:vertical;min-height:60px}
footer{margin:12px 0 16px}.tip{font-size:13px;color:var(--dim)}#msg{color:var(--gold)}[hidden]{display:none!important}
dialog{width:96vw;height:96vh;max-width:none;max-height:none;border:1px solid var(--line);border-radius:12px;background:var(--bg);padding:12px}
dialog[open]{display:flex;flex-direction:column;gap:10px}dialog::backdrop{background:#000c}
#pan{flex:1;overflow:auto;background:#06080b;cursor:grab;touch-action:pan-x pan-y}
#pan img{display:block;margin:auto;max-width:none;user-select:none}
@media(max-width:750px){#checks{grid-template-columns:repeat(2,1fr)}.picture{height:auto;aspect-ratio:5/7}.picture span{font-size:11px;padding:2px}figcaption{font-size:11px;letter-spacing:.5px}figure>button:last-child{font-size:12px}#checks label{padding:5px;font-size:13px}header .grow{width:100%}#reviewer{width:11em}button,select,input{font-size:14px}#pick{order:5;flex-basis:100%}}
</style></head><body>
<header><div class="grow"><div class="tag">Original Template</div><h1>Card review</h1></div>
<div id="progress" aria-live="polite"></div>
<label>Reviewer <input id="reviewer" placeholder="Your name" autocomplete="off"></label>
<button class="primary" id="export" disabled>Export JSON</button></header>
<nav aria-label="Review queue">
<input id="search" type="search" aria-label="Search cards" placeholder="Search names, numbers or flags">
<select id="filter" aria-label="Filter cards"><option value="all">All cards</option><option value="open">Unfinished</option><option value="flag">Flagged</option><option value="done">Completed</option></select>
<select id="pick" aria-label="Card"></select>
<button id="prev" aria-label="Previous card">←</button><button id="next" aria-label="Next card">→</button>
<button id="todo">Next unfinished</button></nav>
<p id="empty" hidden>No matching cards. Change the search or filter to see more.</p>
<main id="main">
<div class="flex"><h2 id="name" class="grow"></h2><span class="dim" id="state"></span></div>
<p id="issues"></p>
<section id="gallery" aria-label="Card images"></section>
<div id="checks"></div>
<label id="noteLabel" for="notes">Notes</label>
<textarea id="notes" rows="2" placeholder="Record anything unusual or explain why the flagged item is acceptable."></textarea>
<footer><span id="remaining" class="grow"></span><button id="advance">Next unfinished →</button></footer>
</main>
<p id="msg" role="status"></p>
<p class="tip">Click any image to zoom. Use Corner to inspect the lower portrait. Check each item only after visual review. For cards without a portrait, verify its absence and explain in Notes. Export requires a name and every card complete. This page keeps progress only until you close or reload it.</p>
<dialog id="zoom" aria-label="Image detail"><div class="flex"><strong class="grow" id="caption"></strong>
<button id="minus" aria-label="Zoom out">−</button><button id="plus" aria-label="Zoom in">+</button>
<button id="fit">Fit</button><button id="corner">Corner</button><button id="close">Close</button></div>
<div id="pan"><img id="big" draggable="false" alt="Enlarged card"></div></dialog>
<script>
'use strict';
const {cards,batchFingerprint}=/*DATA*/;
const $=id=>document.getElementById(id);
const fields=[['headshot','Corner portrait','Hair tips and spacing'],['mainArt','Main artwork','Crop and details'],['frame','Frame','Color and texture'],['legibility','Legibility','Type and power stages']];
const titles=['Print','Display','HD'];
const reviews=cards.map(c=>({id:c.id,fingerprint:c.fingerprint,headshot:false,mainArt:false,frame:false,legibility:false,notes:''}));
let current=0,queue=[],dirty=false;
function ready(i){const r=reviews[i];return fields.every(([k])=>r[k]===true)&&(!cards[i].flags||!!r.notes.trim())}
function status(i){return (ready(i)?'✓ ':cards[i].flags?'! ':'')+cards[i].id}
function refill(){
 const query=$('search').value.trim().toLowerCase().split(/\s+/);
 const mode=$('filter').value;
 queue=[];$('pick').replaceChildren();
 cards.forEach((c,i)=>{
  const s=[c.id,c.status,...c.issues].join(' ').toLowerCase();
  if(!query.every(q=>s.includes(q)))return;
  if((mode==='open'&&ready(i))||(mode==='flag'&&!c.flags)||(mode==='done'&&!ready(i)))return;
  queue.push(i);$('pick').add(new Option(status(i),String(i)));
 });
}
function progress(){
 const num=cards.reduce((n,c,i)=>n+Number(ready(i)),0);
 $('progress').textContent=num+' / '+cards.length+' reviewed';
 $('export').disabled=num!==cards.length||!$('reviewer').value.trim();
 $('todo').disabled=$('advance').disabled=num===cards.length;
 if(current<0)return;
 const r=reviews[current],c=cards[current],needed=fields.filter(([k])=>!r[k]).length;
 $('state').textContent=ready(current)?'Review complete':'Portrait check · '+c.status;
 $('remaining').textContent=ready(current)?'All four checks recorded':needed?needed+' of 4 checks remaining':'Add a note to finish this review.';
 const o=$('pick').selectedOptions[0];if(o)o.textContent=status(current);
}
function go(i){
 current=i;$('main').hidden=i<0;$('empty').hidden=i>=0;$('pick').disabled=i<0;
 $('prev').disabled=queue.indexOf(i)<=0;$('next').disabled=i<0||queue.indexOf(i)===queue.length-1;
 if(i<0){progress();return}
 $('pick').value=String(i);
 const c=cards[i],r=reviews[i];$('name').textContent=c.id;
 const flags=c.issues.slice();
 if(c.status==='none')flags.unshift('No corner portrait detected');
 if(c.status==='review'||c.status==='error')flags.unshift('Portrait requires inspection');
 if(!c.images[0])flags.push('No print reference supplied');
 $('issues').textContent=flags.join(' · ');
 $('notes').value=r.notes;$('notes').required=c.flags;
 $('noteLabel').textContent=c.flags?'Notes required':'Notes (optional)';
 fields.forEach(([k])=>{$(k).checked=r[k]});
 $('gallery').replaceChildren();
 c.images.forEach((src,j)=>{
  const fig=document.createElement('figure'),label=document.createElement('figcaption'),btn=document.createElement('button'),corner=document.createElement('button');
  label.textContent=titles[j];btn.className='picture';btn.setAttribute('aria-label','Zoom '+titles[j]);corner.textContent='Corner';corner.setAttribute('aria-label',titles[j]+' corner');
  const unavailable=message=>{const span=document.createElement('span');span.textContent=message;btn.replaceChildren(span);btn.disabled=corner.disabled=true};
  if(src){
   const img=new Image();img.alt=c.id+' · '+titles[j];img.onerror=()=>unavailable('Image unavailable');img.src=src;btn.append(img);
   btn.onclick=()=>openZoom(src,img.alt,false);corner.onclick=()=>openZoom(src,img.alt,true);
  }else unavailable('No scan');
  fig.append(label,btn,corner);$('gallery').append(fig);
 });
 progress();
}
function filter(){refill();go(queue.includes(current)?current:queue[0]??-1)}
function nextOpen(){
 refill();
 let options=queue.filter(i=>!ready(i));
 if(!options.length){$('search').value='';$('filter').value='open';refill();options=queue}
 const n=options.find(i=>i>current)??options[0];
 if(n!==undefined){go(n);window.scrollTo(0,0)}
}
fields.forEach(([key,title,desc])=>{
 const label=document.createElement('label'),input=document.createElement('input'),t=document.createElement('div'),strong=document.createElement('strong'),d=document.createElement('small');
 input.type='checkbox';input.id=key;input.autocomplete='off';strong.textContent=title;d.textContent=desc;
 input.onchange=()=>{reviews[current][key]=input.checked;dirty=true;progress()};
 t.append(strong,d);label.append(input,t);$('checks').append(label);
});
$('notes').oninput=()=>{reviews[current].notes=$('notes').value;dirty=true;progress()};
$('reviewer').oninput=()=>{dirty=true;progress()};
$('pick').onchange=()=>go(Number($('pick').value));
$('search').oninput=$('filter').onchange=filter;
$('prev').onclick=()=>go(queue[queue.indexOf(current)-1]);
$('next').onclick=()=>go(queue[queue.indexOf(current)+1]);
$('advance').onclick=$('todo').onclick=nextOpen;
$('export').onclick=()=>{
 const reviewer=$('reviewer').value.trim();
 if(!reviewer||!reviews.every((r,i)=>ready(i)))return;
 const content=JSON.stringify({schema:1,batchFingerprint,reviewer,cards:reviews},null,2);
 const a=document.createElement('a');a.download='review.json';
 const url=URL.createObjectURL(new Blob([content+'\n'],{type:'application/json'}));
 a.href=url;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),15000);
 dirty=false;$('msg').textContent='Review exported. Keep the JSON with this batch.';
};
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});
const pan=$('pan'),big=$('big'),zoom=$('zoom');
function size(w,x=.5,y=.5){
 const a=big.naturalWidth/big.naturalHeight;
 if(!Number.isFinite(a))return;
 big.style.width=Math.round(w)+'px';
 pan.scrollLeft=w*x-pan.clientWidth/2;pan.scrollTop=w/a*y-pan.clientHeight/2;
}
function step(f){
 const w=big.offsetWidth,h=big.offsetHeight;
 if(!w||!h)return;
 size(Math.max(100,Math.min(12000,w*f)),Math.min(.5+pan.scrollLeft/w,(pan.scrollLeft+pan.clientWidth/2)/w),h<=pan.clientHeight?.5:(pan.scrollTop+pan.clientHeight/2)/h);
}
function detail(){size(Math.min(pan.clientWidth*3.1,pan.clientHeight*4.5),.145,.873)}
function openZoom(src,title,corner){
 $('caption').textContent=title;zoom.showModal();big.style.width='1px';
 big.onload=()=>corner?detail():size(Math.max(big.naturalWidth,pan.clientWidth),.5,.18);
 big.src=src;
}
$('close').onclick=()=>zoom.close();$('corner').onclick=detail;
$('plus').onclick=()=>step(1.5);$('minus').onclick=()=>step(1/1.5);
$('fit').onclick=()=>size(Math.min(pan.clientWidth,pan.clientHeight*big.naturalWidth/big.naturalHeight));
let drag=null;
pan.onpointerdown=e=>{if(e.pointerType==='mouse'){drag=[e.clientX+pan.scrollLeft,e.clientY+pan.scrollTop];pan.setPointerCapture(e.pointerId)}};
pan.onpointermove=e=>{if(drag){pan.scrollLeft=drag[0]-e.clientX;pan.scrollTop=drag[1]-e.clientY}};
pan.onlostpointercapture=pan.onpointerup=()=>{drag=null};
filter();
</script></body></html>`;
