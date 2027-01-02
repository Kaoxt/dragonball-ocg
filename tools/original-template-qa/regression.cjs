'use strict';
// Run with the private negative fixtures and the original R03 A and B kits outside Git.
const fs=require('node:fs'),p=require('node:path'),z=require('node:zlib'),assert=require('node:assert/strict');
const {checkPortrait}=require('./portrait.cjs'),qa=require('./gate.cjs'),{frameFlags}=require('./check.cjs');
async function main(fixtures,root){
 const known=require('./blocked.json');
 for(const file of ['old-158','old-144','old-032','interim-032']){
  const s=z.gunzipSync(fs.readFileSync(p.join(fixtures,file+'.svg.gz')));
  const id=known[qa.sha(s)];assert(id,'Unknown regression file');
  const old=await checkPortrait(s.toString(),id);
  assert.equal(old.status,'review',file);
  console.log('Caught',file,id,old.findings);
 }
 for(const id of new Set(Object.values(known))){
  const s=fs.readFileSync(p.join(root,id.startsWith('cell-games-')?'B-Portraits':'A-Cards','masters',id+'.svg'),'utf8');
  const r=await checkPortrait(s,id);assert.equal(r.status,'ok',id);
  assert(r.details.portraits.every(x=>x.clippedInk===0));console.log('Accepted geometry',id)
 }
 const smooth={mean:[22,29,20],detail:0},print={mean:[142,30,40],detail:9};
 assert.equal(frameFlags([smooth,smooth],[print,print]).length,4);
 assert.deepEqual(frameFlags([print,print],[print,print]),[]);
 assert.equal((await checkPortrait('<svg/>','empty')).status,'none');
 console.log('Background alerts and unrecognized layout behavior verified.');
}
main(...process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1});
