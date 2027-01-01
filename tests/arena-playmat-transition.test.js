import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {PLAYMATS} from '../public/arena-playmats.js';
import {playmatState, shouldSweep} from '../public/arena-playmat-transition.js';

const players = [{playmat:'eternal-rivals'}, {playmat:'shenrons-dream'}];
const game = {matchId:'first', status:'playing', turn:0, turnNumber:1, phase:'Draw', players};
const start = playmatState(game);
const next = playmatState({...game, turn:1, turnNumber:2});

test('opening and consecutive turns use each incoming owner’s print, in either direction', () => {
  const setup = playmatState({...game, status:'setup'});
  assert.equal(setup.id, 'classic');
  assert.equal(start.id, 'eternal-rivals');
  assert.equal(next.id, 'shenrons-dream');
  assert.ok(shouldSweep(setup, start));
  assert.ok(shouldSweep(start, next));
  assert.ok(shouldSweep(next, playmatState({...game, turnNumber:3})));
  assert.ok(shouldSweep(start, {...next, id:'classic'}));
});

test('combat priority, responses and discards never change the turn owner’s mat', () => {
  for (const phase of ['Planning','Combat','Discard','Rejuvenation']) {
    const state = playmatState({...game, phase, combatActor:1, pendingPower:{owner:1}});
    assert.deepEqual(state, start);
    assert.equal(shouldSweep(start, state), false);
  }
});

test('do not replay on reconnect, rollback, duplicate prints, a new room or a finished match', () => {
  assert.equal(shouldSweep(null, next), false);
  assert.equal(shouldSweep(next, start), false);
  assert.equal(shouldSweep(start, {...next, id:start.id}), false);
  assert.equal(shouldSweep(start, {...next, turnNumber:4}), false);
  assert.equal(shouldSweep(start, {...next, matchId:'second'}), false);
  assert.equal(shouldSweep(start, {...next, status:'finished'}), false);
  assert.equal(playmatState({...game, players:[{},{}]}).id, 'classic');
});

test('every selectable mat has a unique id and a local image', () => {
  assert.equal(new Set(PLAYMATS.map(mat => mat.id)).size, PLAYMATS.length);
  for (const {src} of PLAYMATS) {
    assert.ok(existsSync(new URL('../public' + src, import.meta.url)), src);
  }
});
