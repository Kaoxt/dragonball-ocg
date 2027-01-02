import {test, expect} from '@playwright/test';
import {newGame, addPlayer, act} from '../public/game.js';
import {practiceDeck} from '../public/practice-deck.js';
import {cardBackSrc, coinSrc} from '../public/arena-accessories.js';

function table() {
  const game = newGame();
  for (const seat of [0,1]) {
    addPlayer(game, 'test-' + seat, seat ? 'Bob' : 'Alice');
    const deck = {...practiceDeck(), cardBack:seat ? 'shenron-z' : 'score-gt', coin:seat ? 'majin' : 'capsule'};
    act(game, seat, {type:'load', deck});
  }
  act(game, 0, {type:'start'});
  for (const seat of [0,1]) act(game, seat, {type:'ready'});
  return game;
}

const background = (locator, pseudo = null) => locator.evaluate((el, pseudo) => getComputedStyle(el, pseudo).backgroundImage, pseudo);

for (const seat of [0,1]) test('equipped backs and local coin persist across a template change and reconnect for seat ' + seat, async ({page}) => {
  const game = table();
  test.setTimeout(60000);
  await page.setViewportSize({width:seat ? 390 : 1280, height:900});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.addInitScript(session => {
    const key = 'score-arena-session-v1';
    if (!sessionStorage.getItem(key)) sessionStorage.setItem(key, JSON.stringify(session));
  }, {kind:'practice', version:1, game, seat});
  await page.clock.install({time:new Date('2027-01-01T01:00:00Z')});
  await page.clock.pauseAt(new Date('2027-01-01T01:01:00Z'));
  await page.goto('/arena/');
  const coin = page.locator('#arena-matchup .matchup-coin');
  await expect(coin).toHaveAttribute('data-face', game.firstPlayer.face);
  await expect(coin.locator('.coin-result')).toContainText(game.players[game.turn].name + ' goes first');
  for (const [side,face] of [['front','heads'],['back','tails']]) {
    const surface = coin.locator('.coin-' + side);
    expect(await background(surface)).toContain(coinSrc(game.players[seat].coin, face));
    await expect(surface).toHaveCSS('background-size','100% 100%');
  }

  // The same match must restore without another flip. The opponent's hand
  // and played face-down card reveal only its owner's public accessory.
  const opponent = game.players[1-seat];
  await page.evaluate(() => {
    const key = 'score-arena-session-v1', saved = JSON.parse(sessionStorage.getItem(key));
    const zones = saved.game.players[1-saved.seat].zones;
    saved.game.phase = 'Planning';
    zones.hand.push(zones.deck.pop());
    zones.combat.push({...zones.deck.pop(), faceDown:true});
    sessionStorage.setItem(key, JSON.stringify(saved));
  });
  await page.reload();
  await expect(page.locator('#table')).toBeVisible();
  await expect(page.locator('#arena-matchup')).toBeHidden();
  for (const view of ['classic','v3']) {
    await page.evaluate(view => {
      document.documentElement.dataset.cardView = view;
      window.dispatchEvent(new Event('dragon:card-view-change'));
    }, view);
    for (const owner of [0,1]) {
      const src = cardBackSrc(game.players[owner].cardBack);
      const deck = page.locator(`[data-owner="${owner}"][data-zone="deck"] .life-deck-stack`);
      expect(await background(deck, '::before')).toContain(src);
      await expect(page.locator('#arena-hand-count-' + owner + ' img')).toHaveAttribute('src', src);
    }
    const back = cardBackSrc(opponent.cardBack);
    expect(await background(page.locator('.opponent-hand-backs i'))).toContain(back);
    const card = page.locator('.opponent [data-zone="combat"] .back');
    expect(await background(card)).toContain(back);
    await expect(card).toHaveAccessibleName('Face-down card');
    await expect(card.locator('img')).toHaveCount(0);
  }
  await page.locator('.opponent [data-zone="combat"] .back').dispatchEvent('click');
  await expect(page.locator('#card-zoom-image')).toHaveAttribute('src', cardBackSrc(opponent.cardBack));
  await expect(page.locator('#card-zoom-image')).toHaveAttribute('alt', 'Face-down card');
});
