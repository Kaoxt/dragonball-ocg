'use strict';
// Offline receipt verification. No image library, secrets or network access needed here.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const digest=x=>sha(JSON.stringify(x));
const hex=/^[a-f0-9]{64}$/, safe=/^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const fields=['headshot','mainArt','frame','legibility'];
const text=s=>typeof s==='string'&&s.trim().length>0;
const json=p=>JSON.parse(read(p).toString('utf8'));
function read(file){assert(fs.lstatSync(file).isFile(),'Expected regular file '+file);return fs.readFileSync(file)}
function cardFingerprint(id,h){return digest(['ocg-visual-review-v1',id,h.master,h.display,h.hd,h.print])}
function batch(cards){return digest(cards.map(r=>[r.id,r.fingerprint]).sort(([x],[y])=>x<y?-1:x>y?1:0))}
function pair(id,display,hd){return digest([id,display,hd])}
function checkReceipt(r){
 assert(r?.schema===1&&r.policy==='original-template-v1'&&text(r.reviewer)&&Array.isArray(r.cards)&&r.cards.length,'Missing review identity or entries');
 let seen=new Set();
 for(const c of r.cards){
  assert(safe.test(c.id)&&typeof c.id==='string'&&!seen.has(c.id),'Invalid or repeated review ID');seen.add(c.id);
  for(const k of ['display','hd','master','print'])assert(hex.test(c.hashes[k]),'Missing hash '+k+' for '+c.id);
  assert(!Object.hasOwn(require("./blocked.json"),c.hashes.master),"Known clipped master "+c.id);
  assert.equal(c.fingerprint,cardFingerprint(c.id,c.hashes),'Card fingerprint mismatch '+c.id);
  for(const k of fields)assert.equal(c[k],true,'Incomplete '+k+' review for '+c.id);
  assert(['ok','review','none'].includes(c.portrait)&&Array.isArray(c.findings),'Unrecognized portrait status '+c.id);
  if(c.portrait!=='ok'||c.findings.length)assert(text(c.notes),'Document review of flags for '+c.id);
 }
 assert.equal(r.batchFingerprint,batch(r.cards),'Batch fingerprint mismatch');return r
}
function decisions(report,review){
 assert(report.schema===1&&review?.schema===1&&text(review.reviewer)&&Array.isArray(review.cards),'Missing named reviewer or decisions');
 assert.equal(review.batchFingerprint,report.batchFingerprint,'Stale review batch');
 const byId=new Map(review.cards.map(c=>[c.id,c]));
 assert.equal(report.cards.length,review.cards.length,'Incomplete review');assert.equal(byId.size,review.cards.length,'Duplicate review');
 const cards=report.cards.map(c=>{
  assert(!(c.errors||[]).length,'Blocking issue '+c.id);
  const d=byId.get(c.id);assert(d&&d.fingerprint===c.fingerprint,'Missing or stale review for '+c.id);
  return {id:c.id,hashes:c.hashes,fingerprint:c.fingerprint,portrait:c.portrait.status,findings:[...c.findings,...c.portrait.findings],
   ...Object.fromEntries(fields.map(k=>[k,d[k]])),notes:typeof d.notes==='string'?d.notes.trim():''}
 });
 return checkReceipt({schema:1,policy:'original-template-v1',batchFingerprint:report.batchFingerprint,reviewer:review.reviewer.trim(),cards})
}
function kitFiles(kit,manifest){
 assert(manifest.repository==='Kaoxt/dragonball-ocg'&&manifest.bucket==='dragonball-card-assets'&&Array.isArray(manifest.items)&&manifest.items.length,'Wrong release target');
 const ids=[...new Set(manifest.items.map(i=>i.id))].sort();
 assert(ids.every(n=>typeof n==='string'&&safe.test(n)),'Invalid ID');
 const items=new Map(manifest.items.map(i=>[i.source,i]));
 assert(items.size===2*ids.length&&items.size===manifest.items.length,'Expected one display and HD pair per ID');
 for(const [dir,ext] of [['masters','.svg'],['display','.webp'],['hd','.webp']]){
  const p=path.join(kit,dir);assert(fs.lstatSync(p).isDirectory(),'Require directory '+dir);
  assert.deepEqual(fs.readdirSync(p).sort(),ids.map(n=>n+ext).sort(),'Unexpected or missing files under '+dir);
 }
 return ids.map(id=>{
  const hashes={};
  for(const k of ['display','hd']){
   const source=k+'/'+id+'.webp',item=items.get(source);
   const url='/assets/cards/restored/'+(k==='hd'?'downloads/':'')+'original-template-'+id+'.webp';
   const bytes=read(path.join(kit,source)),h=sha(bytes);
   assert(item?.id===id&&item.sha256===h&&item.size===bytes.length&&item.url===url&&item.key==='sha256/'+h+'.webp','Manifest differs from '+source);
   hashes[k]=h
  }
  hashes.master=sha(read(path.join(kit,'masters',id+'.svg')));
  return {id,hashes}
 })
}
function verifyKit(kit,manifest,r=json(path.join(kit,'site','qa-receipt.json'))){
 checkReceipt(r);const rows=kitFiles(kit,manifest);assert.equal(rows.length,r.cards.length,'Receipt does not match kit');
 const cards=new Map(r.cards.map(c=>[c.id,c]));
 for(const {id,hashes}of rows)for(const k in hashes)assert.equal(cards.get(id)?.hashes[k],hashes[k],'Unreviewed '+k+' for '+id);
 return rows.length
}
function checkRegistry(reg,baseline,receipts){
 assert(reg?.schema===1&&Array.isArray(reg.cards)&&reg.cards.length,'Invalid registry');
 const accepted=new Map(),seen=new Set(),missing=[];
 for(const r of receipts)for(const c of checkReceipt(r).cards){
  if(!accepted.has(c.id))accepted.set(c.id,new Set());
  accepted.get(c.id).add(pair(c.id,c.hashes.display,c.hashes.hd))
 }
 for(const c of reg.cards){
  assert(safe.test(c.id)&&!seen.has(c.id)&&hex.test(c.display.sha256)&&hex.test(c.download.sha256),'Bad registry entry');seen.add(c.id);
  const p=pair(c.id,c.display.sha256,c.download.sha256);
  if(accepted.has(c.id)?!accepted.get(c.id).has(p):baseline[c.id]!==p)missing.push(c.id);
 }
 assert(!missing.length,'Missing matching visual QA evidence for '+missing.join(', '));return seen.size
}
function checkRepo(repo){
 const home=path.join(repo,'tools/original-template-qa'),folder=path.join(home,'receipts');
 const files=fs.existsSync(folder)?fs.readdirSync(folder).filter(n=>n.endsWith('.json')):[];
 const baseline=read(path.join(home,'baseline.json'));assert.equal(sha(baseline),'1ad5c8fc14df400c4f1bf0d72bffad65ed03e9b9593ab91dc098c709ebf0b1f6','Do not regenerate the starting baseline for new releases');
 return checkRegistry(json(path.join(repo,'tools/deployment/original-template.json')),JSON.parse(baseline),files.map(n=>json(path.join(folder,n))))
}
module.exports={json,read,sha,digest,cardFingerprint,batch,pair,checkReceipt,decisions,kitFiles,verifyKit,checkRegistry,checkRepo};
if(require.main===module)console.log('Registry entries checked',checkRepo(path.resolve(process.argv[2]||'.')));
