import {test,expect} from '@playwright/test';
test('Rulebook examples follow Original Template conversions and switch back to V3',async({page})=>{
 // Static test servers have no R2. Prevent the network recovery script from
 // rewriting a missing image URL while we check the selected edition.
 await page.route('**/assets/cards/**',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg"/>'}));
 await page.route('**/api/auth/session',route=>route.fulfill({json:{user:{id:'reader',username:'reader',cardView:'classic'}}}));
 await page.goto('/rulebook/');
 const card=page.locator('img[data-score*="saiyan-001-"]');
 await expect(card).toHaveAttribute('src','/assets/cards/restored/saiyan-001-orange-standing-fist-punch.webp?view=classic');
 await page.evaluate(()=>{
  document.documentElement.dataset.cardView='v3';
  window.dispatchEvent(new Event('dragon:card-view-change'));
 });
 await expect(card).toHaveAttribute('src',await card.getAttribute('data-v3'));
});
test('digital rulebook stays local, searches expanded rules and works on mobile',async({page})=>{
  await page.goto('/rulebook/');
  await expect(page.getByRole('heading',{level:1,name:'Rules',exact:true})).toBeVisible();
  expect(await page.locator('.hero-card img').evaluateAll(images=>images.every(i=>i.complete&&i.naturalWidth>0))).toBe(true);
  await expect(page.locator('iframe, object, embed')).toHaveCount(0);
  await expect(page.locator('[data-chapter]')).toHaveCount(21);
  await page.locator('#rule-search').fill('seventh');
  await expect(page.locator('#dragon-balls')).toBeVisible();
  await expect(page.locator('#dragon-balls details').last()).toHaveAttribute('open','');
  await page.locator('#rule-search').fill('no-rule-matches-this');
  await expect(page.locator('#no-results')).toBeVisible();
  await page.locator('#clear-search').click();
  await expect(page.locator('[data-chapter]:visible')).toHaveCount(21);
  await expect(page.locator('#expand-rules')).toHaveText('Collapse all');
  await page.locator('#expand-rules').click();
  expect(await page.locator('details[open]').count()).toBe(0);
  await page.locator('#expand-rules').click();
  expect(await page.locator('details:not([open])').count()).toBe(0);
  await page.screenshot({path:'test-results/rulebook-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await page.locator('#rule-search').fill('rejuvenation');
  await expect(page.locator('#turn')).toBeVisible();
  await page.locator('#browse-chapters').click();
  await page.locator('.chapter-nav a[href="#setup"]').click();
  await expect(page.locator('#setup')).toBeVisible();
  await expect(page.locator('[data-chapter]:visible')).toHaveCount(21);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.locator('#rule-search').fill('endurance');
  await expect(page.locator('#endurance details').first()).toHaveAttribute('open','');
  await page.screenshot({path:'test-results/rulebook-mobile.png',fullPage:true});
  await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
  expect(await page.locator('details:not([open])').count()).toBe(0);
  await page.emulateMedia({media:'print'});
  await expect(page.locator('[data-chapter]:visible')).toHaveCount(21);
});
test('Physical Attack Table checks ratings, extremes and Z exception',async({page})=>{
  await page.goto('/rulebook/#damage');
  const a=page.locator('#pat-attacker'),d=page.locator('#pat-defender'),result=page.locator('#pat-result');
  await a.selectOption('4'); await d.selectOption('2');
  await expect(result).toHaveText('Base damage: 3 power stages');
  await expect(page.locator('.selected-damage')).toHaveText('3');
  await a.selectOption('0'); await d.selectOption('8');
  await expect(result).toHaveText('Base damage: 0 power stages');
  await a.selectOption('8'); await d.selectOption('0');
  await expect(result).toHaveText('Base damage: 8 power stages');
  await a.selectOption('9');
  await expect(result).toHaveText('Base damage: 2 power stages (Z rating)');
  await a.selectOption('0'); await d.selectOption('9');
  await expect(result).toHaveText('Base damage: 2 power stages (Z rating)');
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});


test('illustrated guide supports tabs, search and mobile navigation',async({page})=>{
  await page.goto('/rulebook/#card-guide');
  await expect(page.getByRole('tab',{name:'Personality',exact:true})).toHaveAttribute('aria-selected','true');
  await expect(page.locator('[data-card-panel]:visible')).toHaveCount(1);
  const markerPositions=await page.locator('#guide-personality .card-pin').evaluateAll(es=>es.map(e=>{const r=e.getBoundingClientRect();return `${r.x},${r.y}`;}));
  expect(new Set(markerPositions).size).toBe(6);
  await page.getByRole('tab',{name:'Energy',exact:true}).click();
  await expect(page.locator('#guide-energy')).toBeVisible();
  await expect(page.locator('#guide-personality')).toBeHidden();
  await page.getByRole('tab',{name:'Energy',exact:true}).press('ArrowRight');
  await expect(page.getByRole('tab',{name:'Event',exact:true})).toBeFocused();
  await expect(page.locator('#guide-event')).toBeVisible();
  await page.locator('#rule-search').fill('sensei capacity');
  await expect(page.locator('#guide-sensei-card')).toBeVisible();
  await expect(page.locator('#guide-sensei-card img')).toHaveCount(0);
  await page.locator('#rule-search').fill('meditation');
  await expect(page.locator('#guide-drill')).toBeVisible();
  await page.locator('#rule-search').fill('');
  await page.setViewportSize({width:390,height:844});
  await expect(page.locator('#chapter-links')).toBeHidden();
  await page.locator('#browse-chapters').click();
  await expect(page.locator('#chapter-links')).toBeVisible();
  await page.locator('.chapter-links a[href="#card-guide"]').click();
  await expect(page.locator('#chapter-links')).toBeHidden();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await expect(page.locator('body')).not.toContainText('Sources and edition notes');
  await page.emulateMedia({media:'print'});
  await expect(page.locator('[data-card-panel]:visible')).toHaveCount(9);
});


test('Expanded CRD opens all 89 PDF pages in the browser and also offers the same download',async({page})=>{
  await page.route('**/assets/cards/**',r=>r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg"/>'}));
  await page.goto('/rulebook/',{waitUntil:'domcontentloaded'});
  const feature=page.locator('#expanded-crd');
  const file='/rulebook/expanded/Expanded-Format-CRD.pdf';
  await expect(feature.getByText('Download PDF')).toHaveAttribute('href',file);
  await feature.getByText('View PDF').click();
  await expect(page.locator('.pdf-sheet')).toHaveCount(89);
  await expect(page.locator('[data-page="1"] canvas')).toBeVisible();
  await expect(page.locator('.crd-download')).toHaveAttribute('href',file);
  await expect(page.locator('.crd-download')).toHaveAttribute('download','Expanded-Format-CRD.pdf');
  const field=page.getByLabel('Page number');
  await field.fill('20');
  await field.press('Enter');
  await page.getByLabel('Next page').click();
  await expect(page.locator('[data-page="21"] canvas')).toBeVisible();
  await page.getByLabel('Jump to section').selectOption({label:'Compare formats'});
  await expect(field).toHaveValue('37');
  await expect(page.locator('[data-page="37"] canvas')).toBeVisible();
  await page.setViewportSize({width:360,height:800});
  await page.getByLabel('Jump to section').selectOption('89');
  await expect(field).toHaveValue('89');
  await expect(page.locator('[data-page="89"] canvas')).toBeVisible();
  await expect(page.getByLabel('Next page')).toBeDisabled();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('Expanded PDF toolbar centers page controls and keeps section and zoom controls visible',async({page})=>{
  await page.goto('/rulebook/expanded/pdf/');
  const tools=page.locator('#pdf-tools');
  await expect(tools).toBeVisible();
  await expect(page.getByLabel('Jump to section')).toHaveCSS('background-image',/chevron-down\.svg/);
  await page.evaluate(()=>document.fonts.ready);
  for(const width of [320,360,390,740,741,800,1280]){
    await page.setViewportSize({width,height:860});
    const layout=await tools.evaluate(toolbar=>{
      const rect=selector=>toolbar.querySelector(selector).getBoundingClientRect();
      const midY=selector=>{const r=rect(selector);return r.y+r.height/2;};
      const all=['#pdf-prev','#pdf-page','#pdf-total','#pdf-next','#zoom-out','#zoom-fit','#zoom-in'];
      if(innerWidth>740)all.push('#pdf-section');
      const centers=all.map(midY);
      const turn=rect('.pdf-turn'),zoom=rect('.pdf-zoom'),bar=toolbar.getBoundingClientRect();
      return {deviation:Math.max(...centers)-Math.min(...centers),overflow:toolbar.scrollWidth-toolbar.clientWidth,
        space:zoom.left-turn.right,center:turn.x+turn.width/2-(bar.x+bar.width/2),fit:rect('#zoom-fit').width};
    });
    expect(layout.deviation,'control alignment at '+width).toBeLessThan(1);
    expect(layout.space).toBeGreaterThan(0);
    expect(layout.overflow).toBeLessThanOrEqual(1);
    expect(layout.fit).toBeGreaterThan(0);
    if(width>740)expect(Math.abs(layout.center)).toBeLessThan(1);
  }
});

test('CRD compares the three Arena formats on phones and desktop',async({page})=>{
  await page.route('**/assets/cards/**',r=>r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg"/>'}));
  await page.goto('/rulebook/#deck-building');
  await page.locator('#deck-building').getByRole('link',{name:'Compare formats'}).click();
  await expect(page).toHaveURL(/\/rulebook\/expanded\/#compare-formats$/);
  const entry=page.locator('#compare-formats');
  await expect(entry).toBeInViewport();
  await expect(entry.locator('thead th')).toHaveText(['Rule','Expanded','Focused Z','Focused GT']);
  const row=label=>entry.locator('tbody tr').filter({hasText:label}).locator('td');
  await expect(row('End of turn')).toHaveText(['Keep up to 2 cards','Keep up to 1 card','Keep up to 2 cards']);
  await expect(row('Ally levels')).toHaveText(['Levels 1–2','At least 2 levels below your highest MP level','Levels 1–2']);
  await expect(entry).toContainText('Super Dragon Fist is banned in Expanded.');
  await expect(entry).toContainText('Focused GT allows one copy across both decks.');
  await expect(entry).toContainText('Focused Z excludes it because it’s a GT card.');
  for(const width of [320,390,800,900,1280]){
    await page.setViewportSize({width,height:840});
    expect(await entry.evaluate(el=>el.scrollWidth<=el.clientWidth && document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
  await page.locator('#rule-search').fill('Focused GT draw');
  await expect(entry).toBeVisible();
  await page.locator('#rule-search').fill('OP34');
  await expect(entry).toBeHidden();
  await expect(page.locator('#super-android-17s-ki-intensity-gt-op-promo-op34')).toBeVisible();
});

test('Expanded CRD shows current deck limits and supports rulebook searches',async({page})=>{
  await page.goto('/rulebook/expanded/');
  await expect(page.locator('[data-section]')).toHaveCount(11);
  await expect(page.locator('.crd-card')).toHaveCount(405);
  await expect(page.locator('#banned-list li')).toHaveCount(10);
  await expect(page.locator('#restricted-list li')).toHaveCount(41);
  await expect(page.locator('#restricted-list')).not.toContainText('Legendary Ki Explosion');
  await expect(page.locator('#restricted-list')).not.toContainText('Instant Teleportation Drill');
  await expect(page.locator('#android-18-lv-1-cell-saga-182')).toContainText('look at the top 6 cards');
  await expect(page.locator('#banned-list')).toContainText('Super Dragon Fist');
  await expect(page.locator('.crd-reader')).not.toContainText(/top *tier *gaming|\bscore\b/i);
  await page.goto('/rulebook/',{waitUntil:'domcontentloaded'});
  await page.locator('#rule-search').fill("Broly's Legendary Ki Explosion");
  await page.locator('#search-crd').click();
  await expect(page.locator('[data-entry]:visible')).toHaveCount(1);
  await expect(page.locator('#brolys-legendary-ki-explosion')).toContainText('3 copies of GT Judge J1, or 4 if Broly is your Main Personality');
  await page.locator('#crd-form button').click();
  await expect(page.locator('#physical-attack-table tbody tr')).toHaveCount(9);
});

test('a shared Expanded ruling stays in view after the document fonts load',async({page})=>{
  await page.setViewportSize({width:390,height:825});
  const anchor='#android-18-lv-1-cell-saga-182';
  await page.goto('/rulebook/expanded/'+anchor);
  await page.reload();
  await page.evaluate(()=>document.fonts.ready);
  await expect(page.locator(anchor)).toBeInViewport();
});
