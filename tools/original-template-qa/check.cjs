'use strict';
// Run in a private work directory. Read-only on card files and print references.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const sharp=require('sharp'),gate=require('./gate.cjs'),{checkPortrait}=require('./portrait.cjs'),{writeReview}=require('./review.cjs');
sharp.concurrency(1);sharp.cache(false);
const {json,read,sha,kitFiles,cardFingerprint,batch,decisions}=gate;
const put=(file,item)=>fs.writeFileSync(file,JSON.stringify(item,null,2)+'\n',{flag:'wx'});
const W=200,H=280;
async function thumbnail(p,side){
 const im=sharp(read(p),{limitInputPixels:60000000,failOn:'error'});
 const m=await im.metadata();
 if(side){
  assert.equal(m.format,'webp');assert.equal(m.width,side);assert.equal(m.height,side*7/5);
  assert.equal(m.pages||1,1,'Animated file');
 }else assert(['jpeg','png','webp'].includes(m.format),'Use a print in JPG, PNG or WebP');
 return im.rotate().resize(W,H,{fit:'fill'}).toColourspace('srgb').ensureAlpha().raw().toBuffer()
}
// A warning only. Compare side-band luminance changes and colors at a common scale.
// Prints vary in alignment, light and foil. The reviewer still checks every frame.
function frame(pixels){
 const bands=[];
 for(const left of [11,179]){
  const rgb=[0,0,0];let total=0,delta=0;
  for(let x=left;x<left+9;x++)for(let y=42;y<228;y+=2){
   const i=4*(y*W+x);total++;
   for(let k=0;k<3;k++){rgb[k]+=pixels[i+k];delta+=Math.abs(pixels[i+k]-pixels[i+k+4])}
  }
  bands.push({mean:rgb.map(t=>Math.round(t/total)),detail:+(delta/total/3).toFixed(2)})
 }
 return bands
}
function frameFlags(a,b){
 const warnings=[];
 for(let k=0;k<2;k++){
  const side=k?'Right':'Left';
  if(b[k].detail>2.2&&a[k].detail<b[k].detail*.35)warnings.push(side+' frame has less texture than the print. Check highlights and streaks.');
  if(Math.max(...a[k].mean.map((x,i)=>Math.abs(x-b[k].mean[i])))>64)warnings.push(side+' frame differs in color. Check print alignment and palette.');
 }
 return warnings
}
async function inspect(kit,prints){
 const man=json(path.join(kit,'site/r2-manifest.json')),rows=kitFiles(kit,man),cards=[];
 const reports={schema:1,cards};
 for(const row of rows){
  const {id,hashes}=row;
  const refs=['jpg','jpeg','png','webp'].map(ext=>path.join(prints,id+'.'+ext)).filter(f=>fs.existsSync(f));
  assert.equal(refs.length,1,'Supply exactly one print reference for '+id);
  const reference=refs[0];hashes.print=sha(read(reference));
  const svg=read(path.join(kit,'masters',id+'.svg')).toString('utf8');
  assert(/<svg[\s>]/.test(svg.slice(0,4096))&&svg.includes('</svg>'),'Missing SVG root '+id);
  const portrait=await checkPortrait(svg,id),errors=[];
  if(Object.hasOwn(require('./blocked.json'),hashes.master))errors.push('This exact master is a known clipping regression.');
  if(portrait.findings.some(f=>f.includes('Known truncated portrait')))errors.push('Known damaged headshot asset. Replace it in the master and regenerate both exports.');
  const a=await thumbnail(path.join(kit,'display',id+'.webp'),1060);
  const h=await thumbnail(path.join(kit,'hd',id+'.webp'),2500);
  const p=await thumbnail(reference,0);
  let diff=0;for(let i=0;i<a.length;i++)diff+=Math.abs(a[i]-h[i]);
  const mae=+(diff/a.length).toFixed(3);
  if(mae>10)errors.push('Display and HD do not match at a common size.');
  const display=frame(a),print=frame(p),findings=frameFlags(display,print);
  if(mae>2.5)findings.push('Inspect both exports for mismatched placement or color.');
  if(portrait.status==='none')findings.push('No recognized headshot layer. Confirm no portrait is expected or inspect the embedded artwork manually.');
  cards.push({id,hashes,reference,portrait,findings,errors,display,print,mae,fingerprint:cardFingerprint(id,hashes)});
  if(cards.length%20===0)console.log('Scanned',cards.length,'of',rows.length)
 }
 reports.batchFingerprint=batch(cards);
 return reports
}
async function main(args){
 const [mode,...values]=args;
 const expect=mode==='scan'?3:mode==='approve'?4:0;
 assert(expect&&values.length===expect,'Usage: node check.cjs scan KIT PRINTS OUT | approve KIT PRINTS REVIEW.json RECEIPT.json');
 const [kit,prints,out,receipt]=values.map(f=>path.resolve(f));
 const r=await inspect(kit,prints),failures=r.cards.filter(c=>c.errors.length);
 const flagged=r.cards.filter(c=>c.findings.length||c.portrait.status!=='ok');
 console.log('Total',r.cards.length,'| portrait flags',r.cards.filter(c=>c.portrait.status!=='ok').length,'| any flags',flagged.length,'| hard failures',failures.length);
 if(mode==='scan'){
  fs.mkdirSync(out,{recursive:true});
  put(path.join(out,'scan.json'),r);
  if(!failures.length)writeReview(r,kit,out);
 }
 if(failures.length)throw Error(failures.map(c=>c.id+' '+c.errors.join(' ')).join('\n'));
 if(mode==='approve'){
  const record=decisions(r,json(out));gate.verifyKit(kit,json(path.join(kit,'site/r2-manifest.json')),record);
  put(receipt,record);console.log('Verified receipt',receipt)
 }else console.log('Review required for every card. No approval recorded.',r.batchFingerprint)
}
module.exports={inspect,frame,frameFlags};
if(require.main===module)main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1});
