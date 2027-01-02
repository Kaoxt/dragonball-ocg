import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import gate from '../tools/original-template-qa/gate.cjs';

const repo=fileURLToPath(new URL('../',import.meta.url));
test('All new or changed Original Template pairs have matching review evidence',()=>{
  assert.ok(gate.checkRepo(repo)>0);
});
const id='example-001-fixture';
const h={master:'1'.repeat(64),display:'2'.repeat(64),hd:'3'.repeat(64),print:'4'.repeat(64)};
const fingerprint=gate.cardFingerprint(id,h);
const reg={schema:1,cards:[{id,display:{sha256:h.display},download:{sha256:h.hd}}]};
const report={schema:1,cards:[{id,hashes:h,fingerprint,findings:[],portrait:{status:'review',findings:['Example mask alert']}}]};
report.batchFingerprint=gate.batch(report.cards);
const review={schema:1,reviewer:'unit test only',batchFingerprint:report.batchFingerprint,cards:[
 {id,fingerprint,headshot:true,mainArt:true,frame:true,legibility:true,notes:'An intentional shoulder crop in the test fixture.'}
]};
test('Missing, incomplete, stale and duplicate approvals fail',()=>{
 assert.throws(()=>gate.checkRegistry(reg,{},[]),/Missing matching/);
 for(const prop of ['headshot','mainArt','frame','legibility','notes','fingerprint']){
  const r=structuredClone(review); delete r.cards[0][prop];
  assert.throws(()=>gate.decisions(report,r));
 }
 assert.throws(()=>gate.decisions(report,{...review,reviewer:''}));
 assert.throws(()=>gate.decisions(report,{...review,cards:[]}));
 assert.throws(()=>gate.decisions(report,{...review,cards:review.cards.concat(review.cards)}));
 const a=gate.decisions(report,review);
 assert.equal(gate.checkRegistry(reg,{},[a]),1);
 for(const k of ['master','display','hd','print']){
  const b=structuredClone(a);b.cards[0].hashes[k]='0'.repeat(64);assert.throws(()=>gate.checkReceipt(b));
 }
 for(const side of ['display','download']){
  const r=structuredClone(reg);r.cards[0][side].sha256='9'.repeat(64);
  const base={[id]:gate.pair(id,r.cards[0].display.sha256,r.cards[0].download.sha256)};
  assert.throws(()=>gate.checkRegistry(r,base,[a]),/Missing matching/);
  assert.throws(()=>gate.checkRegistry(r,{},[a]),/Missing matching/);
 }
});
test('Visual exceptions cannot clear a hard scan failure',()=>{
 const r=structuredClone(report);r.cards[0].errors=['Known bad portrait'];
 assert.throws(()=>gate.decisions(r,review),/Blocking/);
});
