import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PHASES} from '../public/game.js';
import {phaseWindow} from '../public/arena-turn-flow.js';

test('turn strip wraps in game order and shows the same steps as the format',()=>{
  const labels = (phase,format,extra) => phaseWindow({phase,format,...extra},PHASES);
  assert.deepEqual(labels('Draw','z'),['Rejuvenation','Draw','Planning']);
  assert.deepEqual(labels('Non-Combat','z'),['Draw','Planning','Power Up']);
  assert.deepEqual(labels('Combat','z'),['Declare','Combat','Discard']);
  assert.deepEqual(labels('Discard','z',{combatDeclared:false}),['Declare','Discard','Rejuvenation']);
  assert.deepEqual(labels('Declare','z',{combatSkipReason:'Location'}),['Power Up','Declare','Discard']);
  for (const format of ['expanded','gt']){
    assert.deepEqual(labels('Declare',format),['Planning','Power Up','Combat']);
    assert.deepEqual(labels('Power Up',format),labels('Declare',format));
    assert.deepEqual(labels('Combat',format),['Power Up','Combat','Rejuvenation']);
    assert.deepEqual(labels('Discard',format,{combatDeclared:true}),['Combat','Rejuvenation','Draw']);
    assert.deepEqual(labels('Rejuvenation',format,{combatDeclared:false}),['Power Up','Rejuvenation','Draw']);
  }
});
