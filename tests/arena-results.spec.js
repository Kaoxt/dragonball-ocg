import {test, expect} from '@playwright/test';

const landscape = {width:960, height:540};
const portrait = {width:390, height:844};
test.use({viewport:landscape, deviceScaleFactor:1, reducedMotion:'no-preference'});

async function openResults(page, winner, card = {id:'saiyan-158-goku', name:'Goku'}) {
  await page.route('**/arena/results-fixture.html', route => route.fulfill({
    contentType:'text/html',
    body:`<!doctype html><html data-site-design="v2" data-site-variant="v3">
      <link rel="stylesheet" href="/arena/arena.css">
      <link rel="stylesheet" href="/arena/experience.css">
      <link rel="stylesheet" href="/arena/results.css">
      <body class="arena-page arena-table-page"></body></html>`
  }));
  await page.goto('/arena/results-fixture.html');
  await page.evaluate(async ({winner,card}) => {
    const {setupMatchResults} = await import('/arena-results.js');
    const players = [
      {name:'One', level:1, personalities:[card]},
      {name:'Two', level:1, personalities:[{id:'baby-m15-broly', name:'Broly'}]}
    ];
    setupMatchResults(() => null).open({status:'finished', winner, players, log:[]}, 0, true);
  }, {winner,card});
  return page.locator('#arena-results');
}

// Compare actual painted pixels across frames, independently of CSS motion.
async function energyState(canvas) {
  return canvas.evaluate(async node => {
    const ctx = node.getContext('2d');
    const pixels = () => ctx.getImageData(0, 0, node.width, node.height).data;
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    await frame();
    const before = pixels();
    await frame();
    const after = pixels();
    const painted = [before, after].filter(data => data.some(Boolean)).length;
    if (painted === 0) return 'clear';
    if (painted !== 2 || before.length !== after.length) return 'changing';
    return before.some((value, i) => value !== after[i]) ? 'moving' : 'still';
  });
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

test('the Kamehameha stays between Goku’s hands on rotation, including with reduced motion', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  const result = await openResults(page, 0);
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
  const result = await openResults(page, 0);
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
  await expect(result.locator('.result-energy, .result-foreground')).toHaveCount(0);
});

test('a failed wide Goku field uses the fallback aura and recovers on rotation', async ({page}) => {
  const url = '**/arena/results/fields/goku-wide.webp';
  await page.route(url, route => route.fulfill({status:404}));
  const missing = page.waitForResponse(url);
  const result = await openResults(page, 0);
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

test('reduced motion keeps the painting visible and switches artwork on rotation', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  const result = await openResults(page, 1);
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

test('LOSE animates on phones and tablets and stops on Continue', async ({page}) => {
  const result = await openResults(page, 1);
  const canvas = result.locator('.result-energy');
  await expect(result.locator('h2')).toHaveText('LOSE');
  for (const size of [portrait, {width:1000,height:999}, {width:400,height:352}]) {
    await page.setViewportSize(size);
    await expect(result.locator('.results-proceed')).toBeInViewport({ratio:1});
    await expect.poll(() => energyState(canvas)).toBe('moving');
  }
  await result.locator('.results-proceed').click();
  await expect(result.locator('.results-details')).toBeVisible();
  await expect(canvas).toHaveCount(0);
});

test('off-center cutouts stay centered in their slot through rotation', async ({page}) => {
  const result = await openResults(page, 0, {id:'majin-buu-168-kid-trunks',name:'Kid Trunks'});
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
    const result = await openResults(page, winner);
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
