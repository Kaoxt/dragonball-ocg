import {test,expect} from '@playwright/test';
import {newGame,addPlayer,act} from '../public/game.js';
import {practiceDeck} from '../public/practice-deck.js';

test.use({hasTouch:true});

async function table(page, seat) {
  const game = newGame('expanded');
  addPlayer(game, 'a', 'Player');
  addPlayer(game, 'b', 'Opponent');
  for (const i of [0,1]) act(game,i,{type:'load',deck:practiceDeck(!!i)});
  act(game,0,{type:'start'});
  for (const i of [0,1]) act(game,i,{type:'ready'});
  Object.assign(game, {turn:seat, phase:'Declare', turnNumber:3});
  game.players[seat].zones.discard.push(game.players[seat].zones.deck.pop());
  await page.route('**/assets/cards/**', r => r.fulfill({
    contentType:'image/svg+xml', body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="140"/>'
  }));
  await page.addInitScript(({game,seat}) => {
    sessionStorage.setItem('score-arena-session-v1',JSON.stringify({kind:'practice',version:1,seat,game}));
    window.presses = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function(frames, options) {
      const effect = animate.call(this, frames, options);
      if (options?.id === 'life-deck-tap') window.presses.push(effect);
      return effect;
    };
  }, {game,seat});
  await page.goto('/arena/');
  await expect(page.locator('#board .life-deck-stack')).toHaveCount(2);
  await expect(page.locator('#arena-phase-notice')).toBeHidden();
}

for (const [seat,width,height] of [[0,1440,920],[1,390,844]]) {
  test('idle deck taps are visual only for both players at ' + width + 'px', async ({page}) => {
    await page.setViewportSize({width,height});
    await page.emulateMedia({reducedMotion:'no-preference'});
    await table(page, seat);
    const decks = page.locator('#board [data-zone=deck] .pile');
    const state = () => page.evaluate(() => sessionStorage.getItem('score-arena-session-v1'));
    const before = await state();
    const counts = page.locator('#board [data-zone=deck] [data-pile-count]');
    const totals = await counts.allTextContents();
    // Wait for the restored board to finish sizing before sending touch coordinates.
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await decks.first().tap();
    await expect.poll(() => page.evaluate(() => window.presses.length)).toBe(1);
    await decks.last().tap();
    await expect.poll(() => page.evaluate(() => window.presses.length)).toBe(2);
    await decks.last().press('Enter');
    await expect.poll(() => page.evaluate(() => window.presses.length)).toBe(3);
    expect(await page.evaluate(() => window.presses.map(a => a.effect.target.closest('.zone').dataset.owner)))
      .toEqual([String(1-seat),String(seat),String(seat)]);
    await page.evaluate(() => Promise.all(window.presses.filter(a=>a.playState!=='idle').map(a=>a.finished)));
    expect(await counts.allTextContents()).toEqual(totals);
    expect(await state()).toEqual(before);
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await expect(page.locator('.life-deck-stack').first()).toHaveCSS('translate','none');
    await page.locator('.player-field:not(.opponent) [data-zone=discard] button').click();
    await expect(page.locator('#pile-dialog')).toBeVisible();
    expect(await page.evaluate(() => window.presses.length)).toBe(3);
  });
}

test('busy, actionable, empty and reduced-motion stacks stay still', async ({page}) => {
  await page.emulateMedia({reducedMotion:'no-preference'});
  await table(page, 0);
  const deck = page.locator('#board [data-zone=deck] .pile').last();
  await deck.evaluate(button => {
    const stack = button.querySelector('.life-deck-stack');
    for (const [node,flag] of [[stack,'is-shuffling'],[button,'is-available']]) {
      node.classList.add(flag); button.click(); node.classList.remove(flag);
    }
    stack.classList.remove('life-deck-stack'); button.click(); stack.classList.add('life-deck-stack');
    const draw = document.getElementById('arena-draw-layer');
    draw.hidden = false; button.click(); draw.hidden = true;
    button.addEventListener('click', event => event.preventDefault(), {once:true});
    button.click();
  });
  await page.emulateMedia({reducedMotion:'reduce'});
  await deck.tap();
  expect(await page.evaluate(() => window.presses.length)).toBe(0);
});
