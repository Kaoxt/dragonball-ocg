import {test, expect} from '@playwright/test';
import {act, addPlayer, newGame} from '../public/game.js';
import {practiceDeck} from '../public/practice-deck.js';

for (const [seat, width, reduced] of [[0, 1440, false], [1, 390, true]]) {
  test(`turn owner changes the shared print at ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height:900});
    await page.emulateMedia({reducedMotion:reduced ? 'reduce' : 'no-preference'});
    const game = newGame('expanded');
    const mats = seat ? ['buu-candy', 'gohan-strike'] : ['gohan-storm', 'buu-candy'];
    for (const i of [0,1]) addPlayer(game, String(i), 'Player ' + i);
    for (const i of [0,1]) act(game, i, {type:'load', deck:{...practiceDeck(!!i), playmat:mats[i]}});
    act(game, 0, {type:'start'});
    for (const i of [0,1]) act(game, i, {type:'ready'});
    Object.assign(game, {turn:seat, phase:'Rejuvenation', combatDeclared:true, turnNumber:5});
    await page.route('**/assets/cards/**', r => r.fulfill({
      contentType:'image/svg+xml', body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="140"/>'
    }));
    await page.addInitScript(({game, seat}) =>
      sessionStorage.setItem('score-arena-session-v1', JSON.stringify({kind:'practice', version:1, seat, game})),
      {game, seat});
    await page.goto('/arena/');
    const board = page.locator('.shared-playmat');
    const layer = board.locator('.turn-playmat');
    await expect(board).toHaveAttribute('data-playmat', mats[seat]);
    await expect(layer).toHaveCSS('pointer-events','none');
    await expect(layer).not.toHaveAttribute('data-sweeping', /.+/);
    await layer.evaluate(el => {
      window.starts = [];
      new MutationObserver(() => {
        if (el.dataset.sweeping) window.starts.push(el.dataset.sweeping);
      }).observe(el, {attributes:true, attributeFilter:['data-sweeping']});
    });
    await page.locator('[data-action=turnAction]').first().click();
    await expect(board).toHaveAttribute('data-playmat', mats[seat]);
    await page.locator('[data-confirm-turn]').click();
    await expect(board).toHaveAttribute('data-playmat', mats[1-seat]);
    await expect(layer).not.toHaveAttribute('data-sweeping', /.+/);
    expect(await page.evaluate(() => window.starts)).toEqual(reduced ? [] : ['opponent']);
    await page.locator('#switch-seat').evaluate(button => button.click());
    await expect(board).toHaveAttribute('data-playmat', mats[1-seat]);
    await expect(board.locator('canvas')).toHaveCount(1);
  });
}
