import {test, expect} from '@playwright/test';

const landscape = {width:960, height:540};
const portrait = {width:390, height:844};
test.use({viewport:landscape, deviceScaleFactor:1, reducedMotion:'no-preference'});

async function openResults(page, winner) {
  await page.route('**/arena/results-fixture.html', route => route.fulfill({
    contentType:'text/html',
    body:`<!doctype html><html data-site-design="v2" data-site-variant="v3">
      <link rel="stylesheet" href="/arena/arena.css">
      <link rel="stylesheet" href="/arena/experience.css">
      <link rel="stylesheet" href="/arena/results.css">
      <body class="arena-page arena-table-page"></body></html>`
  }));
  await page.goto('/arena/results-fixture.html');
  await page.evaluate(async winner => {
    const {setupMatchResults} = await import('/arena-results.js');
    const players = [
      {name:'One', level:1, personalities:[{id:'saiyan-158-goku', name:'Goku'}]},
      {name:'Two', level:1, personalities:[{id:'baby-m15-broly', name:'Broly'}]}
    ];
    setupMatchResults(() => null).open({status:'finished', winner, players, log:[]}, 0, true);
  }, winner);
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

test('energy moves around the full-body figure, resizes and follows live motion preferences', async ({page}) => {
  const result = await openResults(page, 0);
  const subject = result.locator('.result-subject');
  const field = result.locator('.result-field');
  const canvas = result.locator('.result-energy');
  await expect(subject).toHaveAttribute('src', '/arena/results/figures/goku.webp');
  await subject.evaluate(img => img.decode());
  await expect(field).toHaveCSS('background-image', /aura\.webp/);
  await expect(field).toHaveCSS('filter', /hue-rotate/);
  await expect(subject).not.toHaveCSS('filter', /hue-rotate/);
  await expect(subject).toHaveCSS('filter', /result-finish-goku/);
  await expect(result.locator('.result-field + .result-energy')).toHaveCount(1);
  await expect(result.locator('#result-finish-goku feFlood')).toHaveAttribute('width', /^0\.\d+/);
  for (const size of [landscape, portrait]) {
    await page.setViewportSize(size);
    const box = await result.locator('.result-scene').boundingBox();
    await expect.poll(() => canvas.evaluate(({width,height}) => ({width,height}))).toEqual({
      width:Math.round(box.width), height:Math.round(box.height)
    });
    await expect.poll(() => energyState(canvas)).toBe('moving');
    await expect(subject).toBeInViewport({ratio:1});
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect.poll(() => energyState(canvas)).toBe('clear');
  await expect(field).toHaveCSS('animation-name', 'none');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await expect.poll(() => energyState(canvas)).toBe('moving');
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
  });
}
