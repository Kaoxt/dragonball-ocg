'use strict';
// Read-only collector portrait checks. Deliberately separate from full scene artwork.
const sharp=require('sharp');
const {createHash}=require('node:crypto');
// SHA-256 of prior embedded images with confirmed incomplete upper contours.
const knownBad=new Set([
  "0996f5c8e035b7638bbfe38f4019aa7bf1ed285cee251e7162160190f0e97433",
  "0ded25421790f538ceca0c4c293e7a19f296bf74c9c1c995f484bb48f8248f21",
  "21713f8fc8a93918dd21bb992703da9c4f53bbb1e9feeeae58665283a8db347a",
  "7866ed6197ab1148b76d62f632483a27fbd2ea8da889bab8980078ef1bc9729a",
  "93cde5eb2ee6dfc896e2fe567fd5e649e67842d6f7d7176806227a55243a4bb0",
  "b73083f1793d6821075bbd09e29234ec8d1622bed30eb39c263d2ae1720df673",
  "cc107a562ee8819ac3230d4940ccaba9f2ccad38af248a43cc5c9ac0d61bfc8b",
  "d0edb6ca96affdcc3805a4af89b8f16ac85ae1618b1343285efb3d1316d3754f",
  "d1472e9ec66d18e326e17ba721018f620a679b4644db3abca215396497b0eee8"
]);
function attrs(tag){
 const a=Object.create(null);
 for(const pair of tag.matchAll(/([:\w-]+)\s*=\s*(["'])([\s\S]*?)\2/g)) a[pair[1]]=pair[3];
 return a;
}
function clipFor(svg,before,img){
 const active=[];
 for(const m of before.matchAll(/<g\b[^>]*>|<\/g\s*>/gi)){
  if(m[0].startsWith('</'))active.pop();
  else if(!m[0].endsWith('/>'))active.push(attrs(m[0]));
 }
 const trail=[...active,img];
 const refs=trail.flatMap((a,i)=>{const id=a['clip-path']?.match(/^url\(#([\w:.-]+)\)$/)?.[1];return id?[{id,i}]:[]});
 const ref=refs.at(-1);
 if(!ref)return {reason:'No local portrait clip. Confirm the visible area manually.'};
 const def=Array.from(svg.matchAll(/<clipPath\b([^>]*)>([\s\S]*?)<\/clipPath>/g)).find(v=>attrs(v[1]).id===ref.id);
 if(!def||/objectBoundingBox|transform=/.test(def[1])||trail.slice(ref.i+1).some(a=>a.transform)||img.transform)return {reason:'Unresolved portrait clip or coordinate transform.'};
 // Rebuild only the local primitive. No URL, expression, or external file is rendered.
 const match=def[2].trim().match(/^<(path|rect|polygon|circle|ellipse)\b([^>]+)\/\s*>$/);
 if(!match||/transform=/.test(match[2]))return {reason:'Complex clipping path requires visual verification.'};
 const shape=attrs(match[2]),terms=[];
 for(const k of ['x','y','width','height','d','points','cx','cy','r','rx','ry']){
  if(!(k in shape))continue;
  if(!/^[\s\d.,+eEaAcChHlLmMqQsStTvVzZ-]+$/.test(shape[k]))return {reason:'Unresolved clipping geometry.'};
  terms.push(k+'="'+shape[k]+'"');
 }
 return {id:ref.id,shape:'<'+match[1]+' '+terms.join(' ')+' />'};
}
async function checkPortrait(svgString,id){
 const findings=[],details={id,portraits:[]};
 const finish=status=>({status:findings.length?'review':status,findings,details});
 try{
 const svg=String(svgString);
 for(const m of svg.matchAll(/<image\b[^>]+>/gi)){
  const a=attrs(m[0]);
  if(!/(?:portrait|corner-|headshot|avatar|collector-photo|port-photo)/i.test(a.id||'')&&!/<g\b[^>]*id=["'](?:portrait|collector-photo)["'][^>]*>\s*$/.test(svg.slice(Math.max(0,m.index-250),m.index)))continue;
  const d={image:a.id||'portrait'};details.portraits.push(d);
  const uri=a['xlink:href']||a.href||'';
  if(!/^data:image\/(?:png|webp|jpe?g);base64,/i.test(uri)){findings.push('Portrait has no supported embedded raster.');continue}
  const data=Buffer.from(uri.slice(uri.indexOf(',')+1),'base64');
  d.sha256=createHash('sha256').update(data).digest('hex');
  if(knownBad.has(d.sha256))findings.push('Known truncated portrait source. Restore the full head silhouette before fitting.');
  const [x,y,w,h]=d.placement=[+(a.x||0),+(a.y||0),+a.width,+a.height];
  if(!d.placement.every(Number.isFinite)||w<=0||h<=0){findings.push('Portrait dimensions require review.');continue}
  const {data:p,info}=await sharp(data,{limitInputPixels:20000000}).ensureAlpha().extractChannel('alpha').raw().toBuffer({resolveWithObject:true});
  const W=info.width,H=info.height;
  let first=H,last=0,total=0;
  for(let j=0;j<p.length;j++){if(p[j]<128)continue;const row=Math.floor(j/W);first=Math.min(first,row);last=row;total++}
  if(!total){findings.push('Portrait image is empty.');continue}
  let topInk=0;
  for(let j=first*W;j<(first+1)*W;j++)if(p[j]>=128)topInk++;
  d.source=[W,H];d.firstInkRow=first;d.firstRowInk=topInk;
  if(first<=Math.max(2,H*.009)&&topInk>Math.max(5,W*.065))findings.push('A broad flat contour touches the top of the portrait source. Check for trimmed hair or head.');
  const clip=clipFor(svg,svg.slice(0,m.index),a);
  if(clip.reason){findings.push(clip.reason);continue}
  d.clip=clip.id;
  if(a.preserveAspectRatio!=='none'&&Math.abs(w/h-W/H)>.005){findings.push('Aspect fitting requires a visual check.');continue}
  const layer='<svg xmlns="http://www.w3.org/2000/svg" width="'+W+'" height="'+H+'" viewBox="'+[x,y,w,h].join(' ')+'" preserveAspectRatio="none">'+clip.shape+'</svg>';
  const mask=await sharp(Buffer.from(layer)).ensureAlpha().extractChannel('alpha').raw().toBuffer();
  const end=Math.min(last+1,first+Math.ceil((last-first+1)*(clip.id==='profile'?.185:.45)));
  let lost=0,ink=0,topLost=0;
  for(let j=first*W;j<end*W;j++)if(p[j]>=128){ink++;if(mask[j]<128){lost++;if(j<(first+2)*W)topLost++}}
  Object.assign(d,{checkedRows:[first,end-1],headInk:ink,clippedInk:lost,clippedAtTop:topLost});
  if(lost>0)findings.push('The '+clip.id+' clip hides '+lost+' opaque samples in the upper portrait. Inspect the hairline, head and upper accessories.');
 }
 if(!details.portraits.length&&/(?:id=["'](?:portrait|port-photo|portrait-print|footer-portrait-limit|headshot|avatar)|id=["']corner-[^"']+["'][^>]*href=)/i.test(svg))findings.push('Portrait layer identified but no supported portrait image was found.');
 return finish(details.portraits.length?'ok':'none');
 }catch(e){findings.push('Portrait check incomplete: '+String(e.message).slice(0,150));return finish('review')}
}
module.exports={checkPortrait};
