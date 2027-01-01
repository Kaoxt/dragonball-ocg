import test from 'node:test';
import assert from 'node:assert/strict';
import {act, addPlayer, newGame, parseDeck, view} from '../public/game.js';
import {playtestDeck} from '../public/practice-deck.js';

const mats = ['gohan-storm', 'buu-candy'];
function table(first = 0) {
  const g = newGame('z');
  for (const seat of [0, 1]) {
    addPlayer(g, String(seat), seat ? 'Opponent' : 'Player');
    act(g, seat, {type:'load', deck:{...playtestDeck(seat !== first), playmat:mats[seat]}});
  }
  return g;
}

test('both seats see the turn owner’s mat across a pass, resume and undo, without revealing private cards', () => {
  for (const first of [0, 1]) {
    const g = table(first);
    if (first === 1) g.computerSeat = 1;
    act(g, 0, {type:'start'});
    for (const seat of [0, 1]) act(g, seat, {type:'ready'});
    const check = (game, owner) => {
      for (const seat of [0, 1, -1]) {
        const state = view(game, seat);
        assert.equal(state.turn, owner);
        assert.deepEqual(state.players.map(p => p.playmat), mats);
        for (const [i, p] of state.players.entries()) {
          assert.deepEqual(p.zones.deck, {count:game.players[i].zones.deck.length});
          if (i !== seat) {
            assert.equal(p.decklist, undefined);
            assert.deepEqual(p.zones.hand, {count:game.players[i].zones.hand.length});
          }
        }
      }
    };
    check(g, first);
    g.phase = 'Declare';
    act(g, first, {type:'turnAction', expectedVersion:g.version, combat:false});
    const resumed = JSON.parse(JSON.stringify(g));
    check(resumed, 1 - first);
    act(resumed, first, {type:'undo'});
    check(resumed, first);
    assert.throws(() => act(resumed, first, {type:'load', deck:playtestDeck()}), /Decks lock/);
  }
});

test('legacy rooms, invalid IDs and replacement decks fall back to the classic mat', () => {
  const deck = playtestDeck();
  for (const playmat of [undefined, null, 'unknown', 'https://example.test/art', '__proto__', ['eternal-rivals'], {id:'eternal-rivals'}]) {
    assert.equal(parseDeck({...deck, playmat}).playmat, 'classic');
  }
  const g = table();
  act(g, 0, {type:'load', deck});
  assert.equal(g.players[0].playmat, 'classic');
  delete g.players[1].playmat;
  assert.deepEqual(view(g, 0).players.map(p => p.playmat), ['classic', 'classic']);
});
