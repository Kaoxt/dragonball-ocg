import { test, expect } from '@playwright/test';
import { newGame, addPlayer, act } from '../public/game.js';
import { practiceDeck } from '../public/practice-deck.js';
import { catalog } from '../public/cards/catalog.js';

async function expectPileFace(slot, rotation, opponent = false) {
  const image = slot.locator('img');
  await expect(image).toHaveCSS('rotate', rotation);
  const face = await image.evaluate(img => {
    const frame = img.parentElement.getBoundingClientRect(), art = img.getBoundingClientRect();
    const transform = getComputedStyle(img).transform;
    return {
      aspect: frame.height / frame.width,
      offset: Math.max(...['left','top','right','bottom'].map(edge => Math.abs(frame[edge] - art[edge]))),
      facing: transform === 'none' ? 1 : new DOMMatrix(transform).a
    };
  });
  expect(face.aspect).toBeCloseTo(7/5, 1);
  expect(face.offset).toBeLessThan(1);
  expect(face.facing).toBeCloseTo(opponent ? -1 : 1);
}

for (const width of [390, 1280]) {
  test(`field cards fill portrait pile slots and open landscape at ${width}px`, async ({page}) => {
    const game = newGame();
    for (const seat of [0, 1]) {
      addPlayer(game, String(seat), seat ? 'Opponent' : 'You');
      act(game, seat, {type:'load', deck:practiceDeck(seat === 1)});
    }
    act(game, 0, {type:'start'});
    for (const seat of [0, 1]) act(game, seat, {type:'ready'});
    game.phase = 'Planning';
    const field = {discard:'android-007-blasted-land', removed:'android-008-gravity-chamber'};
    const card = id => ({...catalog.find(c => c.id === id), uid:crypto.randomUUID()});
    for (const player of game.players) {
      for (const [zone, id] of Object.entries(field)) {
        player.zones[zone] = [card('saiyan-006-red-lunge-punch'), card(id)];
      }
    }
    await page.setViewportSize({width, height:900});
    await page.addInitScript(game => sessionStorage.setItem('score-arena-session-v1',
      JSON.stringify({kind:'practice', version:1, game, seat:0})), game);
    // The browser suite runs without the full artwork archive.
    await page.route('**/assets/cards/**', route => {
      const path = new URL(route.request().url()).pathname;
      const wide = Object.values(field).some(id => path === '/assets/cards/' + id + '.webp');
      const [w,h] = wide ? [1484,1060] : [1060,1484];
      return route.fulfill({contentType:'image/svg+xml', body:`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"/>`});
    });
    await page.goto('/arena/');
    for (const [zone, id] of Object.entries(field)) {
      for (const seat of [0, 1]) {
        const cover = page.locator(`[data-pile="${seat}:${zone}"] .pile-cover`);
        await expect(cover.locator('img')).toHaveAttribute('src', new RegExp(id));
        await expectPileFace(cover, '-90deg', seat === 1);
      }
      await page.locator(`[data-pile="0:${zone}"]`).click();
      const cards = page.locator('#pile-cards .card');
      await expect(cards).toHaveCount(2);
      await expectPileFace(cards.first(), '-90deg');
      await expectPileFace(cards.last(), 'none');
      await cards.first().click();
      const zoom = page.locator('#card-zoom-image');
      await expect(zoom).toHaveAttribute('src', new RegExp(id));
      await expect.poll(() => zoom.evaluate(img => img.clientWidth / img.clientHeight)).toBeCloseTo(7/5, 1);
      await page.locator('#close-card-zoom').click();
      // Original Template images are already printed sideways.
      const cover = page.locator(`[data-pile="1:${zone}"] .pile-cover`);
      await cover.locator('img').evaluate((img,id) => { img.src = '/assets/cards/restored/original-template-' + id + '.webp'; }, id);
      await expectPileFace(cover, 'none', true);
    }
  });

  test(`piles stay compact and let cards be inspected and moved at ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height:900});
    await page.goto('/arena/');
    await page.evaluate(async () => {
      const {newGame, addPlayer, act} = await import('/game.js');
      const {practiceDeck} = await import('/practice-deck.js');
      const {saveArenaSession} = await import('/arena-session.js');
      const game = newGame();
      for (const seat of [0, 1]) {
        addPlayer(game, String(seat), seat ? 'Opponent' : 'You');
        act(game, seat, {type:'load', deck:practiceDeck(seat === 1)});
      }
      act(game, 0, {type:'start'});
      for (const seat of [0, 1]) act(game, seat, {type:'ready'});
      game.phase = 'Planning';
      const zones = game.players[0].zones;
      // Use ordinary combat cards. A randomly chosen Dragon Ball would go to
      // the bottom of the Life Deck when moved to the discard pile.
      for (const id of ['saiyan-006-red-lunge-punch','saiyan-007-red-reverse-punch','frieza-005-red-energy-disk']) {
        const index = zones.deck.findIndex(card=>card.id===id);
        if (index < 0) throw Error('Missing pile test card ' + id);
        zones.removed.push(...zones.deck.splice(index,1));
      }
      saveArenaSession({kind:'practice', game, seat:0});
    });
    await page.reload();
    const switchSeat = async () => {
      await page.locator('#battle-log-toggle').click();
      await page.locator('#switch-seat').click();
    };
    const inspectPile = pile => pile.locator('[data-pile]').click();
    const deck = page.locator('.player-field:not(.opponent) [data-zone=deck]');
    const deckCounts = page.locator('[data-zone=deck] [data-pile-count]:visible');
    const discardCounts = page.locator('[data-zone=discard] [data-pile-count]:visible');
    const removedCounts = page.locator('[data-zone=removed] [data-pile-count]:visible');
    await expect(deckCounts).toHaveText(['50', '47']);
    await expect(discardCounts).toHaveText(['0', '0']);
    await expect(removedCounts).toHaveText(['0', '3']);
    await page.clock.install();
    await deck.locator('.pile-open').click();
    await deck.locator('.pile-open').press('Enter');
    await page.clock.fastForward(3000);
    await expect(page.locator('[data-pile-count]:visible')).toHaveCount(6);
    await expect(page.locator('#pile-dialog')).toBeHidden();
    const removed = page.locator('.player-field:not(.opponent) [data-zone="removed"]');
    const discard = page.locator('.player-field:not(.opponent) [data-zone="discard"]');
    const switchView=cardView=>page.evaluate(view=>{
      document.documentElement.dataset.cardView=view;
      window.dispatchEvent(new Event('dragon:card-view-change'));
    },cardView);
    await expect(removed.locator('.pile-open')).toHaveAccessibleName(/Your Banished pile/);
    await switchView('classic');
    await expect(removed.locator('.pile-open')).toHaveAccessibleName(/Your Removed from Game pile/);
    await expect(page.locator('.opponent [data-zone="removed"] .pile-open')).toHaveAccessibleName(/Opponent’s Removed from Game pile/);
    await discard.locator('.pile-open').click();
    await expect(page.locator('#pile-dialog')).toBeHidden();
    await page.clock.fastForward(2100);
    await expect(discardCounts).toHaveText(['0', '0']);
    await expect(deckCounts).toHaveText(['50', '47']);
    const initialHeight = (await removed.boundingBox()).height;
    await expect(removed.locator('.zone-label')).toContainText('3');
    await expect(removed.locator('.pile-cover')).toHaveCount(1);
    await expectPileFace(removed.locator('.pile-cover'), 'none');
    await inspectPile(removed);
    await expect(page.locator('#pile-dialog')).toBeVisible();
    await expect(page.locator('#pile-cards .card')).toHaveCount(3);
    await expect(page.locator('#pile-title')).toHaveText('Your Removed from Game · 3');
    await switchView('v3');
    await expect(page.locator('#pile-title')).toHaveText('Your Banished · 3');
    await switchView('classic');
    await expect(page.locator('#pile-title')).toHaveText('Your Removed from Game · 3');
    await page.locator('#pile-cards .card').first().click();
    await expect(page.locator('#pile-dialog')).toBeHidden();
    await page.locator('#destination').selectOption('discard');
    await page.locator('#move-selected').click();
    await expect(removedCounts).toHaveText(['0', '2']);
    expect((await removed.boundingBox()).height).toBe(initialHeight);
    await expect(discardCounts).toHaveText(['0', '1']);
    await expectPileFace(discard.locator('.pile-cover'), 'none');
    await expect(page.locator('#card-zoom')).toBeHidden();
    await discard.locator('[data-pile]').press('Enter');
    await expect(page.locator('#pile-cards .card')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('#pile-dialog')).toBeHidden();
    await inspectPile(discard);
    await page.locator('#pile-cards .card').first().click();
    await expect(page.locator('#destination option[value=removed]')).toHaveText('Removed from Game');
    await switchView('v3');
    await expect(page.locator('#destination option[value=removed]')).toHaveText('Banished');
    await page.keyboard.press('Escape');
    await expect(page.locator('#card-zoom')).toBeHidden();
    await inspectPile(removed);
    await page.locator('#pile-cards .card').first().click();
    await page.getByRole('button', {name:'Flip',exact:true}).click();
    await page.locator('#close-card-zoom').click();
    await switchSeat();
    await expect(deckCounts).toHaveText(['47', '50']);
    await expect(removedCounts).toHaveText(['2', '0']);
    await expect(discardCounts).toHaveText(['1', '0']);
    await expect(page.locator('.opponent [data-zone=removed] .pile-cover img')).toHaveAttribute('src',/^\/assets\/dragon-ball-online-card-back\.webp(?:\?|$)/);
    await inspectPile(page.locator('.opponent [data-zone="removed"]'));
    await page.locator('#pile-cards .card').first().click();
    await expect(page.locator('#inspect h2')).toHaveText('Face-down card');
    await expect(page.locator('#move-selected')).toHaveCount(0);
    await expect(page.locator('#inspect')).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.locator('#close-card-zoom').click();
    await switchSeat();
    await removed.scrollIntoViewIfNeeded();
    await page.screenshot({path:`test-results/compact-piles-${width}.png`});
  });
}
