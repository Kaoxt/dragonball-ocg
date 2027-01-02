import test from 'node:test';
import assert from 'node:assert/strict';
import {PLAYMATS} from '../public/arena-playmats.js';
import {createDeck, deckPlaymat, exportDeck, refreshPersonalityMetadata} from '../public/decks/store.js';
import {encodeDeck} from '../public/decks/deck-code.js';
import {createBackerSystem} from '../public/cards/gt-backers.js';
import {parseDeck} from '../public/game.js';
import {gtFixture} from './support/gt-backer-fixture.js';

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

test('custom backs and coins round trip through Arena JSON independently of the GT Backer and shared code', async () => {
  const {deck, backer, catalog} = gtFixture();
  const code = await encodeDeck(deck);
  const original = exportDeck(deck);
  const selected = {playmat:'gohan-strike', cardBack:'shenron-z', coin:'majin'};
  const restored = refreshPersonalityMetadata(JSON.parse(JSON.stringify({...deck,...selected})));
  const exported = exportDeck(restored);
  assert.deepEqual(exported, {...original,...selected});
  assert.equal(await encodeDeck(restored), code);
  const parsed = parseDeck(exported, {backers:createBackerSystem(catalog)});
  assert.equal(parsed.cardBack, selected.cardBack);
  assert.equal(parsed.coin, selected.coin);
  assert.equal(parsed.backer.id, backer.id);
  assert.equal(parsed.personalities[0].backerId, backer.id);
  for (const value of [undefined, 'default', 'https://example.test/track', {id:'score-gt'}, ['majin'], null]) {
    assert.deepEqual(exportDeck({...deck,cardBack:value,coin:value}), original);
  }
});
