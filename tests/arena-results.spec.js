import {test, expect} from '@playwright/test';

const landscape = {width:960, height:540};
const portrait = {width:390, height:844};
test.use({viewport:landscape, deviceScaleFactor:1, reducedMotion:'no-preference'});

async function openResults(page, winner, card = {id:'saiyan-158-goku', name:'Goku'}, automatic = false, seat = 0, seriesWins) {
  await page.route('**/arena/results-fixture.html', route => route.fulfill({
    contentType:'text/html',
    body:`<!doctype html><html data-site-design="v2" data-site-variant="v3">
      <link rel="stylesheet" href="/arena/arena.css">
      <link rel="stylesheet" href="/surfaces-design.css">
      <link rel="stylesheet" href="/arena/experience.css">
      <link rel="stylesheet" href="/news-theme.css">
      <link rel="stylesheet" href="/arena/results.css">
      <body class="arena-page arena-table-page"></body></html>`
  }));
  await page.goto('/arena/results-fixture.html');
  await page.evaluate(async ({winner,card,automatic,seat,seriesWins}) => {
    const {setupMatchResults} = await import('/arena-results.js');
    const players = [
      {name:'One', level:1, personalities:[card]},
      {name:'Two', level:1, personalities:[{id:'baby-m15-broly', name:'Broly'}]}
    ];
    const game = {matchId:'review', status:'finished', winner, players, log:[], turnNumber:3, seriesWins};
    const results = setupMatchResults(() => null, {
      canRematch:() => true,
      rematch:() => { window.rematches++; },
      lobby:() => { window.returned = true; results.close(); }
    });
    window.rematches = 0;
    window.updateMatch = change => results.render(Object.assign(game,change),seat);
    if (automatic) {
      const button = document.createElement('button');
      button.textContent = 'Match Results';
      button.setAttribute('data-show-results','');
      button.onclick = () => results.open(game,seat);
      document.body.append(button);
      results.render(game,seat);
    } else {
      results.open(game,seat,true);
    }
  }, {winner,card,automatic,seat,seriesWins});
  return page.locator('#arena-results');
}

// Compare actual painted pixels across frames, independently of CSS motion.
async function energyState(canvas, frames = 1) {
  return canvas.evaluate(async (node, frames) => {
    const ctx = node.getContext('2d');
    const pixels = () => ctx.getImageData(0, 0, node.width, node.height).data;
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    await frame();
    const before = pixels();
    for (let i = 0; i < frames; i++) await frame();
    const after = pixels();
    const painted = [before, after].filter(data => data.some(Boolean)).length;
    if (painted === 0) return 'clear';
    if (painted !== 2 || before.length !== after.length) return 'changing';
    return before.some((value, i) => value !== after[i]) ? 'moving' : 'still';
  }, frames);
}

async function expectGokuField(result, file) {
  const field = result.locator('.result-field.is-painted');
  const image = field.locator('.result-environment');
  await expect(image).toBeVisible();
  await expect(image).toHaveCSS('opacity', '1');
  // A picture may still show its previous source during rotation. Check the
  // selected, decoded asset as well as the blurred fill behind it.
  await expect.poll(() => image.evaluate(img =>
    img.complete && img.naturalWidth > 0 && new URL(img.currentSrc, location.href).pathname
  )).toBe('/arena/results/fields/' + file);
  await image.evaluate(img => img.decode());
  await expect.poll(() => field.evaluate(el => el.style.getPropertyValue('--field-paint')))
    .toContain('/arena/results/fields/' + file);
  await expect(field).not.toHaveCSS('background-image', /aura\.webp/);
}

async function expectEnergyLayers(result, state) {
  // A fallback can replace the figure and detach a canvas that is still being
  // painted. Check both live layers, on their respective sides of the image.
  for (const selector of ['.result-field + .result-energy', '.result-subject ~ .result-foreground']) {
    const layer = result.locator('.result-scene > ' + selector);
    await expect(layer).toHaveCount(1);
    await expect(layer).toBeVisible();
    await expect.poll(() => energyState(layer)).toBe(state);
  }
}

const illustrationSelector = '.result-scene[data-style="hd"] .result-illustration';

test('v3 action icons stay alongside card thumbnails in both Battle Logs', async ({page}) => {
  await page.setViewportSize({width:320,height:700});
  const dialog = await openResults(page,0);
  await page.evaluate(async () => {
    const {setupBattleLog} = await import('/arena-battle-log.js');
    document.body.insertAdjacentHTML('beforeend', '<section id="battle-log"><button id="battle-log-toggle"></button><div id="battle-log-content"><ol id="log"></ol></div></section>');
    const cards = [
      {name:'Red Energy Disk',image:'/arena/portraits/goku.webp'},
      {name:'Blue Sliding Dodge',image:'/arena/portraits/vegeta.webp'}
    ];
    setupBattleLog(cards).render({
      matchId:'review',
      players:['One','Two'].map(name => ({name,personalities:[],zones:{}})),
      log:[
        'One played Empowerment! from hand to Setups.',
        'One · Red Style Mastery: Used power.',
        'One used Red Energy Disk for an energy attack. Two may respond.',
        'Two blocked Red Energy Disk with Blue Sliding Dodge. 0 damage applied.',
        'Two took the hit. 3 life cards applied.',
        'One : blocked Red Energy Disk with Blue Sliding Dodge.'
      ].map(text => ({text,at:Date.now()}))
    },0);
  });
  await dialog.locator('.results-proceed').click();
  await dialog.locator('[data-results="log"]').click();
  for (const list of [page.locator('#log'), dialog.locator('ol.results-log')]) {
    await expect(list.locator('.battle-entry-icon svg')).toHaveCount(6);
    const swords = list.locator('.battle-entry-attack path');
    await expect(swords).toHaveCount(2);
    await expect(swords.first()).toHaveAttribute('transform','rotate(-48)');
    await expect(swords.last()).toHaveAttribute('transform','rotate(48)');
    await expect(list.locator('.battle-entry-defense .battle-entry-icon path')).toHaveCount(1);
    await expect(list.locator('.battle-entry-defense > img')).toHaveAttribute('src','/arena/portraits/vegeta.webp');
    await expect(list.locator('.battle-entry-chat img')).toHaveCount(0);
    await expect(list.locator('.battle-entry-placement .battle-entry-kind')).toHaveText('Setup');
    await expect(list.locator('.battle-entry-mastery p')).toHaveText('Red Style Mastery: Used power.');
    await expect(list.locator('.battle-entry-damage')).toHaveCount(1);
    expect(await list.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
});

test('online requests update the same result scene until both seats start a new match', async ({page}) => {
  const result = await openResults(page,1,undefined,true);
  await result.locator('.results-proceed').click();
  const button = result.locator('[data-results="rematch"]');
  const layer = await result.locator('.result-energy').elementHandle();
  await expect(result.locator('.results-actions button')).toHaveText(['Rematch','Battle Log','View Table','Return to Lobby']);
  await expect(result.locator('[data-results-pane=summary]')).toHaveCSS('border-top-width','0px');
  for (const el of await result.locator('.results-actions button').all()) {
    await expect(el).toHaveCSS('background-image','none');
    const face = await el.evaluate(b => {
      const css = getComputedStyle(b,'::before');
      return {color:css.backgroundImage, transform:css.transform};
    });
    expect(face.color).toContain('rgb(44, 47, 55)');
    expect(face.transform).not.toBe('none');
  }
  const state = (ready,connected = [true,true]) =>
    page.evaluate(rematch => window.updateMatch({rematch}),{ready,connected});
  await button.click();
  await state([true,false]);
  await expect(button).toHaveText('Cancel Request');
  await state([true,false],[true,false]);
  await expect(button).toBeEnabled();
  await expect(result.locator('.rematch-status')).toHaveText('Your opponent disconnected.');
  await button.click();
  await state([false,false]);
  await expect(button).toHaveText('Rematch');
  await state([false,false],[true,false]);
  await expect(button).toBeDisabled();
  await state([false,true]);
  await expect(button).toHaveText('Accept Rematch');
  await result.locator('[data-results="log"]').click();
  await state([false,true]);
  await expect(result.locator('ol.results-log')).toBeVisible();
  await result.getByRole('button',{name:'Back to Results'}).click();
  await expect(result.locator('[data-results="log"]')).toBeFocused();
  expect(await layer.evaluate(el => el.isConnected)).toBe(true);
  await button.click();
  expect(await page.evaluate(() => window.rematches)).toBe(3);
  await page.evaluate(() => window.updateMatch({status:'setup',matchId:'next'}));
  await expect(result).not.toBeVisible();
  expect(await layer.evaluate(el => el.isConnected)).toBe(false);
});

test('the Battle Log and four actions fit a short landscape screen', async ({page}) => {
  await page.setViewportSize({width:640,height:360});
  const result = await openResults(page,0);
  await result.locator('.results-proceed').click();
  for (const b of await result.locator('.results-actions button').all()) {
    await expect(b).toBeInViewport({ratio:1});
  }
  await result.locator('[data-results="log"]').click();
  const log = result.locator('[data-results-pane=log]');
  await expect(log.locator('.results-card')).toBeInViewport({ratio:1});
  expect(await log.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await log.getByRole('button',{name:'Back to Results'}).click();
  await result.locator('[data-results="lobby"]').click();
  await expect(result).not.toBeVisible();
  expect(await page.evaluate(() => window.returned)).toBe(true);
});

test('each seat sees its own score first and artwork reaches the VS bar throughout results', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize({width:600,height:960});
  for (const seat of [0,1]) {
    const result = await openResults(page,0,undefined,false,seat,[2,1]);
    await expect(result.locator('h2')).toHaveText(seat ? 'LOSE' : 'WIN');
    for (const action of [null,'.results-proceed','[data-results="log"]']) {
      if (action) await result.locator(action).click();
      await expect(result.locator('.series-wins')).toHaveText(seat ? ['1','2'] : ['2','1']);
      await expect(result.locator('.results-heading h2 img')).toBeInViewport({ratio:1});
      const scene = await result.locator('.result-scene').boundingBox();
      const strip = await result.locator('.results-heading').boundingBox();
      expect(scene.x).toBeCloseTo(0);
      expect(scene.y).toBeCloseTo(0);
      expect(scene.width).toBe(600);
      expect(scene.height).toBeGreaterThanOrEqual(strip.y);
      expect(scene.height).toBeLessThan(strip.y + strip.height);
    }
  }
});

test('phone summary keeps its controls in view and follows device motion changes', async ({page}) => {
  await page.setViewportSize({width:320,height:568});
  await page.emulateMedia({reducedMotion:'reduce'});
  const result = await openResults(page,0);
  const painting = result.locator(illustrationSelector);
  await result.locator('.results-proceed').click();
  await expect(result.locator('[data-results="log"]')).toBeInViewport({ratio:1});
  await expect(result.locator('[data-results="close"]')).toBeInViewport({ratio:1});
  await expectIllustrationMotion(painting,'clear');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await expectIllustrationMotion(painting,'moving');
  await result.locator('[data-results="log"]').click();
  await page.emulateMedia({reducedMotion:'reduce'});
  await expectIllustrationMotion(painting,'clear');
  await result.getByRole('button',{name:'Back to Results'}).click();
  await expectIllustrationMotion(painting,'clear');
  await page.keyboard.press('Escape');
  await expect(result).not.toBeVisible();
  await expect(result.locator('canvas')).toHaveCount(0);
});

for (const [seat, outcome] of [[0,'WIN'],[1,'LOSE']]) {
  test('Match Results replays '+outcome+' without auto-replaying on reload', async ({page}) => {
    // Restore the same finished match in a new document, preserving sessionStorage.
    let result = await openResults(page,seat,undefined,true);
    await expect(result.locator('h2')).toHaveText(outcome);
    await expect(result.locator(illustrationSelector)).toHaveCount(1);
    result = await openResults(page,seat,undefined,true);
    await expect(result.locator('.results-details')).toBeVisible();
    await expectIllustrationMotion(result.locator(illustrationSelector), 'moving');
    await result.locator('[data-results="close"]').click();
    await page.locator('[data-show-results]').click();
    await expect(result.locator('h2')).toHaveText(outcome);
    await expectIllustrationMotion(result.locator(illustrationSelector), 'moving');
    await result.locator('.results-proceed').click();
    await expect(result.locator('.results-details')).toBeVisible();
    await expectIllustrationMotion(result.locator(illustrationSelector), 'moving');
    await result.locator('[data-results="close"]').click();
    await expect(result.locator('canvas')).toHaveCount(0);
  });
}

async function expectIllustrationMotion(illustration, state) {
  for (const selector of ['canvas.result-attenuation', 'canvas.result-energy']) {
    const layer = illustration.locator(selector);
    await expect(layer).toHaveCount(1);
    // The lighting pass can be throttled below the display refresh rate.
    await expect.poll(() => energyState(layer, 4)).toBe(state);
  }
}

test('HD Goku keeps the whole painting and both beam layers aligned through rotation', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  const result = await openResults(page, 0);
  const illustration = result.locator(illustrationSelector);
  const image = illustration.locator('img.result-subject');
  await expect(image).toHaveAttribute('src', '/arena/results/hd/goku.webp');
  await image.evaluate(img => img.decode());
  await expect(image).toHaveCSS('opacity', '1');
  await expect(image).not.toHaveCSS('filter', /blur|result-finish/);
  await expect(result.locator('canvas')).toHaveCount(2);
  for (const size of [landscape, portrait]) {
    await page.setViewportSize(size);
    await expect(image).toBeInViewport({ratio:1});
    await expect(result.locator('.results-proceed')).toBeInViewport({ratio:1});
    await expect.poll(() => illustration.evaluate(wrapper => {
      const img = wrapper.querySelector('img.result-subject');
      const box = img.getBoundingClientRect();
      const {naturalWidth:w, naturalHeight:h} = img;
      // The decoded painting and the two light passes share a 3:4 plane.
      if (w < box.width || h < box.height || w * 4 !== h * 3) return false;
      if (Math.abs(box.width - box.height * w/h) > 1) return false;
      return [wrapper, ...wrapper.querySelectorAll('canvas')].every(layer => {
        const bounds = layer.getBoundingClientRect();
        return ['left','top','width','height'].every(k => Math.abs(bounds[k] - box[k]) < 1);
      });
    })).toBe(true);
    await expectIllustrationMotion(illustration, 'clear');
  }
});

test('HD beam lighting responds to motion and tab visibility, persists in menus and stops on close', async ({page}) => {
  const result = await openResults(page, 0);
  const illustration = result.locator(illustrationSelector);
  await expect(illustration.locator('img.result-subject')).toBeVisible();
  for (const size of [landscape, portrait]) {
    await page.setViewportSize(size);
    await expect(illustration.locator('canvas.result-energy')).toBeVisible();
    await expect(illustration.locator('canvas.result-attenuation')).toBeVisible();
    await expectIllustrationMotion(illustration, 'moving');
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  await expectIllustrationMotion(illustration, 'clear');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await expectIllustrationMotion(illustration, 'moving');

  // Simulate a background tab without suppressing the test's own frame callbacks.
  const setHidden = hidden => page.evaluate(hidden => {
    Object.defineProperties(document, {
      hidden: {configurable:true, value:hidden},
      visibilityState: {configurable:true, value:hidden ? 'hidden' : 'visible'}
    });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await setHidden(true);
  await expectIllustrationMotion(illustration, 'clear');
  await setHidden(false);
  await expectIllustrationMotion(illustration, 'moving');
  const layers = await illustration.locator('canvas').elementHandles();
  await result.locator('.results-proceed').click();
  await expect(result.locator('.results-details')).toBeVisible();
  await expect(result.locator('.results-proceed')).toBeHidden();
  for (const layer of layers) expect(await layer.evaluate(node => node.isConnected)).toBe(true);
  await expectIllustrationMotion(illustration, 'moving');
  await result.locator('[data-results="log"]').click();
  await expect(result.locator('.results-log-heading')).toBeVisible();
  for (const layer of layers) expect(await layer.evaluate(node => node.isConnected)).toBe(true);
  await expectIllustrationMotion(illustration, 'moving');
  await page.keyboard.press('Escape');
  await expect(result.locator('.results-details')).toBeVisible();
  await expectIllustrationMotion(illustration, 'moving');
  await result.locator('[data-results="close"]').click();
  await expect(result.locator('canvas, .result-illustration')).toHaveCount(0);
  // A detached canvas can still be painted if a frame callback leaked.
  for (const layer of layers) {
    expect(await energyState(layer, 4)).toBe('clear');
    await layer.dispose();
  }
});

// Keep the original composition and its own error recovery under test even
// for forms that now have a dedicated HD painting.
async function openLegacyResults(page, winner, card) {
  await page.route('**/arena/results/hd/*.webp', route => route.fulfill({status:404}));
  const missingGoku = winner === 0 && !card && page.waitForResponse('**/arena/results/hd/goku.webp');
  const result = await openResults(page, winner, card);
  if (missingGoku) expect((await missingGoku).status()).toBe(404);
  await expect(result.locator('.result-scene')).toHaveAttribute('data-style', /^(figure|painting|portrait)$/);
  return result;
}

for (const [card, style, file] of [
  [{id:'majin-buu-152-goku-super-saiyan-3', name:'Super Saiyan 3 Goku'}, 'hd', 'hd/goku-ssj3-z.webp'],
  [{id:'majin-buu-168-kid-trunks', name:'Kid Trunks'}, 'figure', 'figures/kid-trunks-ssj.webp']
]) {
  test(`${card.name} keeps a 2× display surface and live energy on tablet rotation`, async ({page, browserName}) => {
    test.slow(browserName === 'firefox', 'Software rendering of two large canvases can take several frames.');
    await page.setViewportSize({width:960, height:1376});
    const open = style === 'hd' ? openResults : openLegacyResults;
    const result = await open(page, 0, card);
    const scene = result.locator(`.result-scene[data-style="${style}"]`);
    const image = scene.locator('img.result-subject');
    const surface = scene.locator('canvas.result-sampling');
    await expect(image).toHaveAttribute('src', '/arena/results/' + file);
    await image.evaluate(img => img.decode());
    await expect(surface).toBeVisible();
    await expect(image).toHaveCSS('opacity', '0');
    const native = await image.evaluate(img => [img.naturalWidth, img.naturalHeight]);
    const sample = await surface.evaluate(canvas => {
      const {width, height} = canvas;
      const {data} = canvas.getContext('2d').getImageData(0, 0, width, height);
      return {size:[width, height], painted:data.some(value => value !== 0)};
    });
    expect(sample).toEqual({size:native.map(n => 2*n), painted:true});

    // The legacy cutout has its own framing transform. Check that its new
    // surface follows the original when the available width changes.
    const drift = () => surface.evaluate(canvas => {
      const source = canvas.previousElementSibling.getBoundingClientRect();
      const box = canvas.getBoundingClientRect();
      return Math.max(...['left','top','width','height'].map(k => Math.abs(source[k] - box[k])));
    });
    await expect.poll(drift).toBeLessThan(1);
    await page.setViewportSize({width:1376, height:960});
    await expect.poll(drift).toBeLessThan(1);
    const energy = scene.locator('canvas.result-energy');
    await expect.poll(() => energyState(energy), {timeout:12000}).toBe('moving');
    if (style === 'hd') {
      await expectIllustrationMotion(result.locator(illustrationSelector), 'moving');
      await page.emulateMedia({reducedMotion:'reduce'});
      await expectIllustrationMotion(result.locator(illustrationSelector), 'clear');
    }
    await result.locator('.results-proceed').click();
    await expect(surface).toBeVisible();
    await result.locator('[data-results="close"]').click();
    await expect(result.locator('.result-sampling')).toHaveCount(0);
  });
}

test('the Kamehameha stays between Goku’s hands on rotation, including with reduced motion', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  const result = await openLegacyResults(page, 0);
  await result.locator('.result-subject').evaluate(img => img.decode());
  for (const size of [portrait, {width:960,height:1376}, landscape, {width:1024,height:768}]) {
    await page.setViewportSize(size);
    const wide = size.width > size.height;
    await expectGokuField(result, wide ? 'goku-wide.webp' : 'goku.webp');
    await expect.poll(() => result.evaluate((dialog, wide) => {
      const figure = dialog.querySelector('.result-subject');
      const pose = figure.getBoundingClientRect();
      const scale = Math.min(pose.width/figure.naturalWidth, pose.height/figure.naturalHeight);
      // Measured centers on the lossless pose and the two painted backdrops.
      const x = pose.left + pose.width/2 + (691-429)*scale;
      const y = pose.top + pose.height/2 + (471-504)*scale;
      const field = dialog.querySelector('.result-environment').getBoundingClientRect();
      const [u,v] = wide ? [975/1374,570/1145] : [825/992,742/1586];
      return Math.hypot(x-field.left-u*field.width, y-field.top-v*field.height);
    }, wide)).toBeLessThan(2);
  }
});

test('Goku switches painted fields on rotation and both energy layers follow motion preferences', async ({page}) => {
  const result = await openLegacyResults(page, 0);
  const subject = result.locator('.result-subject');
  const field = result.locator('.result-field');
  const canvas = result.locator('.result-energy');
  await expect(subject).toHaveAttribute('src', '/arena/results/figures/goku.webp');
  await subject.evaluate(img => img.decode());
  await expect(field).not.toHaveCSS('filter', /hue-rotate/);
  await expect(subject).not.toHaveCSS('filter', /hue-rotate/);
  await expect(subject).toHaveCSS('filter', /result-finish-goku/);
  await expect(result.locator('#result-finish-goku feFlood')).toHaveAttribute('width', /^0\.\d+/);
  for (const [size, file] of [[landscape,'goku-wide.webp'], [portrait,'goku.webp']]) {
    await page.setViewportSize(size);
    await expectGokuField(result, file);
    const box = await result.locator('.result-scene').boundingBox();
    await expect.poll(() => canvas.evaluate(({width,height}) => ({width,height}))).toEqual({
      width:Math.round(box.width), height:Math.round(box.height)
    });
    await expectEnergyLayers(result, 'moving');
    await expect(subject).toBeInViewport({ratio:1});
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  await expectEnergyLayers(result, 'clear');
  await expect(field).toHaveCSS('animation-name', 'none');
  await expectGokuField(result, 'goku.webp');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await expectEnergyLayers(result, 'moving');
  await result.locator('.results-proceed').click();
  await expect(result.locator('.results-details')).toBeVisible();
  await expectEnergyLayers(result, 'moving');
  await result.locator('[data-results="close"]').click();
  await expect(result.locator('.result-energy, .result-foreground')).toHaveCount(0);
});

test('a failed wide Goku field uses the fallback aura and recovers on rotation', async ({page}) => {
  const url = '**/arena/results/fields/goku-wide.webp';
  await page.route(url, route => route.fulfill({status:404}));
  const missing = page.waitForResponse(url);
  const result = await openLegacyResults(page, 0);
  expect((await missing).status()).toBe(404);
  const fallback = result.locator('.result-field.is-missing');
  await expect(fallback).toHaveCSS('background-image', /aura\.webp/);
  await expect(fallback).not.toHaveClass(/\bis-painted\b/);
  await expect(result.locator('.result-subject')).toHaveAttribute('src','/arena/results/figures/goku.webp');
  await expectEnergyLayers(result, 'moving');
  await page.setViewportSize(portrait);
  await expectGokuField(result, 'goku.webp');
  await expect(fallback).toHaveCount(0);
  await expectEnergyLayers(result, 'moving');
});

test('LOSE illuminates the painted beams independently of the artwork', async ({page}) => {
  const result = await openResults(page, 1);
  const plate = result.locator(illustrationSelector);
  await expect(result.locator('h2')).toHaveText('LOSE');
  await expect(plate.locator('img')).toHaveAttribute('src','/arena/results/hd/broly.webp');
  await expect(plate.locator('.result-attenuation')).toHaveCSS('mix-blend-mode', 'multiply');
  await expect(plate.locator('.result-energy')).toHaveCSS('mix-blend-mode', 'screen');
  await expectIllustrationMotion(plate, 'moving');
  await result.locator('.results-proceed').click();
  await expectIllustrationMotion(plate, 'moving');
  await result.locator('[data-results="close"]').click();
  await expect(plate).toHaveCount(0);
});

test('reduced motion keeps the painting visible and switches artwork on rotation', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  const result = await openLegacyResults(page, 1);
  const painting = result.locator('picture .result-subject');
  for (const [size, file] of [[landscape,'broly.webp'], [portrait,'broly-tall.webp']]) {
    await page.setViewportSize(size);
    await expect.poll(() => painting.evaluate(img => new URL(img.currentSrc, location.href).pathname))
      .toBe('/arena/results/' + file);
    await painting.evaluate(img => img.decode());
    await expect(painting).toBeVisible();
    await expect.poll(() => energyState(result.locator('.result-energy'))).toBe('clear');
  }
});

test('LOSE plays through the summary on phones and tablets and stops on close', async ({page}) => {
  const result = await openLegacyResults(page, 1);
  const canvas = result.locator('.result-energy');
  await expect(result.locator('h2')).toHaveText('LOSE');
  for (const size of [portrait, {width:1000,height:999}, {width:400,height:352}]) {
    await page.setViewportSize(size);
    await expect(result.locator('.results-proceed')).toBeInViewport({ratio:1});
    await expect.poll(() => energyState(canvas)).toBe('moving');
  }
  await result.locator('.results-proceed').click();
  await expect(result.locator('.results-details')).toBeVisible();
  await expect.poll(() => energyState(canvas)).toBe('moving');
  await result.locator('[data-results="close"]').click();
  await expect(canvas).toHaveCount(0);
});

test('off-center cutouts stay centered in their slot through rotation', async ({page}) => {
  const result = await openLegacyResults(page, 0, {id:'majin-buu-168-kid-trunks',name:'Kid Trunks'});
  const image = result.locator('.result-subject');
  await expect(image).toHaveAttribute('src', '/arena/results/figures/kid-trunks-ssj.webp');
  await image.evaluate(img => img.decode());
  for (const size of [portrait, landscape]) {
    await page.setViewportSize(size);
    await expect.poll(() => image.evaluate(img => {
      const box = img.getBoundingClientRect();
      const scene = img.closest('.result-scene').getBoundingClientRect();
      const scale = Math.min(box.width/img.naturalWidth,box.height/img.naturalHeight);
      const x = box.left + box.width/2 + (12-61)*scale/2;
      const y = box.top + box.height/2 + (4-139)*scale/2;
      const tall = matchMedia('(max-aspect-ratio:11/10)').matches;
      return Math.hypot(x-scene.left-scene.width*(tall ? .50 : .66),
        y-scene.top-scene.height*(tall ? .50 : .49));
    })).toBeLessThan(1);
  }
});

for (const [kind, winner, file, avatar] of [
  ['figure', 0, 'figures/goku.webp', 'goku'],
  ['painting', 1, 'broly-tall.webp', 'broly']
]) {
  test(`a missing ${kind} falls back to the winner's HD portrait`, async ({page}) => {
    await page.setViewportSize(portrait);
    const url = '**/arena/results/' + file;
    await page.route(url, route => route.fulfill({status:404}));
    const missing = page.waitForResponse(url);
    const result = await openLegacyResults(page, winner);
    expect((await missing).status()).toBe(404);
    const image = result.locator('.result-scene[data-style=portrait] > img');
    await expect(image).toHaveAttribute('src', '/arena/portraits/hd/' + avatar + '.webp');
    await expect(image).not.toHaveCSS('filter', /result-finish/);
    await image.evaluate(img => img.decode());
    await expect(image).toBeInViewport({ratio:1});
    await expect(result.locator('.result-field')).toBeVisible();
    if (kind === 'figure') {
      await expectGokuField(result, 'goku.webp');
      await expectEnergyLayers(result, 'moving');
    } else {
      await expect.poll(() => energyState(result.locator('.result-energy'))).toBe('moving');
    }
  });
}
