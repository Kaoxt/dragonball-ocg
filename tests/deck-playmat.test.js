import test from 'node:test';
import assert from 'node:assert/strict';
import {PLAYMATS} from '../public/arena-playmats.js';
import {createDeck, deckPlaymat, exportDeck, refreshPersonalityMetadata} from '../public/decks/store.js';
import {encodeDeck} from '../public/decks/deck-code.js';

test('the Builder and Arena agree on the selected playmat after each deck reloads', async () => {
  const deck = createDeck('expanded');
  const classic = exportDeck(deck);
  const code = await encodeDeck(deck);
  const saved = PLAYMATS.map(mat => ({...createDeck('expanded'), playmat:mat.id}));
  const loaded = JSON.parse(JSON.stringify(saved)).map(refreshPersonalityMetadata);
  for (const [i, current] of loaded.entries()) {
    assert.equal(deckPlaymat(current), PLAYMATS[i]);
    const expected = current.playmat === 'classic' ? classic : {...classic, playmat:current.playmat};
    assert.deepEqual(exportDeck(current), expected);
    assert.equal(await encodeDeck(current), code, 'cosmetics do not change the shared QR code');
  }
});

test('unknown playmat values never become preview URLs or part of the Arena deck', () => {
  const owner = createDeck();
  for (const playmat of [undefined, 'classic', 'https://untrusted.test/track', {id:'classic',src:'user-image'}, null]) {
    const untrusted = {...owner,playmat};
    assert.equal(deckPlaymat(untrusted).id, 'classic');
    assert.ok(PLAYMATS.includes(deckPlaymat(untrusted)));
    assert.equal(Object.hasOwn(exportDeck(untrusted), 'playmat'), false);
  }
});
