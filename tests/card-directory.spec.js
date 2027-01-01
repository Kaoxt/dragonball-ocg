import {test,expect} from '@playwright/test';
import {catalog} from '../public/cards/catalog.js';
import {promoDirectory} from '../public/cards/promo-collections.js';

for(const width of [320,390,768,1280])test(`set banners and global search at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:900});
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto('/cards/');
 await expect(page.locator('#set-directory')).toBeVisible();
 await expect(page.locator('#card-browser')).toBeHidden();
 await expect(page.locator('.catalog-card')).toHaveCount(0);
 await expect(page.locator('.set-tile')).toHaveCount(promoDirectory(catalog).sets.length);
 for(const slug of ['saiyan-saga','frieza-saga','trunks-saga']){
  const tile=page.locator(`.set-tile[href="/cards/${slug}/"]`);
  await expect(tile).toBeVisible();
  await expect.poll(()=>tile.locator('img').evaluateAll(images=>images.length>0&&images.every(img=>img.naturalWidth>0))).toBe(true);
 }
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
 await page.screenshot({path:`/tmp/card-sets-${width}.png`,fullPage:true});
 const search=page.getByRole('searchbox',{name:'Search cards',exact:true});
 const clear=page.getByRole('button',{name:'Clear search'});
 await expect(search).toHaveAttribute('placeholder','Search by name or card number');
 await expect(page.getByRole('button',{name:'Search cards',exact:true})).toHaveCount(0);
 await expect(clear).toBeHidden();
 await expect(page.locator('#filters')).toBeHidden();
 const sort=page.getByRole('combobox',{name:'Sort cards by'});
 await expect(sort).toBeVisible();
 const dropdown=await sort.boundingBox(),arrow=await page.locator('#order').boundingBox();
 const filters=await page.locator('#filter-toggle').boundingBox();
 expect(Math.abs(arrow.y-filters.y)).toBeLessThan(1);
 expect(arrow.x-(dropdown.x+dropdown.width)).toBeGreaterThan(10);
 if(width>=768){
  const field=await page.locator('#card-search').boundingBox();
  expect(dropdown.x-field.x-field.width).toBeLessThan(arrow.x-dropdown.x-dropdown.width);
  expect(Math.abs(dropdown.y-field.y)).toBeLessThan(2);
 }
 await search.pressSequentially('Goku');
 await expect(search).toBeFocused();
 await expect(clear).toBeVisible();
 await clear.click();
 await expect(page.locator('#set-directory')).toBeVisible();
 await expect(search).toHaveValue('');
 await expect(search).toBeFocused();
 await expect(clear).toBeHidden();
 await search.fill('Goku');
 await expect(page).toHaveURL(/\/cards\/all\/\?query=Goku$/);
 await expect(page.locator('#set-directory')).toBeHidden();
 await expect(page.locator('#query')).toHaveValue('Goku');
 await expect(page.locator('#query')).toBeVisible();
 await expect(page.locator('#set')).toHaveValue('');
 await expect(page.locator('.catalog-card')).toHaveCount(54);
 const paths=await page.locator('.catalog-card').evaluateAll(cards=>cards.map(card=>new URL(card.href).pathname));
 expect(new Set(paths.map(path=>path.split('/')[2])).size).toBeGreaterThan(1);
 await page.reload();
 await expect(page.locator('#query')).toHaveValue('Goku');
 await page.locator('.catalog-card').first().click();
 await expect(page.locator('#card-detail')).toBeVisible();
 await page.locator('#close-detail').click();
 await expect(page).toHaveURL(/\/cards\/all\/\?query=Goku$/);
 await page.getByRole('link',{name:'All sets',exact:true}).click();
 await expect(page.locator('#set-directory')).toBeVisible();
 await page.locator('.set-tile[href="/cards/frieza-saga/"]').click();
 await expect(page.locator('#set')).toHaveValue('Frieza Saga');
 await expect(page.locator('.catalog-card')).toHaveCount(54);
 await page.reload();
 await expect(page.locator('#set')).toHaveValue('Frieza Saga');
 await page.goBack();
 await expect(page.locator('#set-directory')).toBeVisible();
 await page.getByRole('link',{name:'Browse all cards'}).click();
 await expect(page).toHaveURL(/\/cards\/all\/$/);
 await expect(page.locator('.catalog-card')).toHaveCount(54);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
 expect(errors).toEqual([]);
});

test('All cards fills 18 three-card rows per page at 800px without repeating cards',async({page})=>{
 await page.setViewportSize({width:800,height:1280});
 await page.goto('/cards/all/');
 const cards=page.locator('#card-grid .catalog-card');
 const pagination=page.locator('#pagination-bottom');
 const links=new Set();
 for(const number of [1,2]){
  if(number===2)await pagination.getByRole('link',{name:'Next page'}).click();
  await expect(pagination.locator('[aria-current=page]')).toHaveText(String(number));
  await expect(cards).toHaveCount(54);
  const rows=await cards.evaluateAll(items=>{
   const byRow=new Map();
   for(const card of items){
    if(!byRow.has(card.offsetTop))byRow.set(card.offsetTop,[]);
    byRow.get(card.offsetTop).push(card.href);
   }
   return [...byRow.values()];
  });
  expect(rows.map(row=>row.length)).toEqual(Array(18).fill(3));
  for(const href of rows.flat())links.add(href);
  expect(links.size).toBe(54*number);
 }
});

for(const width of [390,1280])test(`Cards and Decks share the full Filters background at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:900});
 await page.route('**/api/auth/session',route=>route.fulfill({json:{user:null}}));
 await page.route('**/api/decks?list=1*',route=>route.fulfill({json:{decks:[],page:1,hasMore:false}}));
 const background=selector=>page.locator(selector).evaluate(button=>{
  const face=getComputedStyle(button,'::before'),dots=getComputedStyle(button,'::after');
  // A generic summary chevron used to limit the texture to 18px in one corner.
  return {gradient:face.backgroundImage,border:face.borderColor,shadow:face.boxShadow,angle:face.transform,
   pattern:dots.backgroundImage,mask:dots.maskImage,
   fullSize:parseFloat(dots.width)>button.clientWidth*.8&&parseFloat(dots.height)>button.clientHeight*.8};
 });
 await page.goto('/decks/?view=public');
 const expected=await background('#directory-toggle');
 expect(expected.fullSize).toBe(true);
 expect(expected.pattern).toContain('radial-gradient');
 await page.goto('/cards/');
 expect(await background('#filter-toggle')).toEqual(expected);
 await page.locator('#filter-toggle').click();
 await expect(page.locator('#filters')).toBeVisible();
 expect(await background('#filter-toggle')).toEqual(expected);
});

test('set links and global search remain available before JavaScript loads',async({browser})=>{
 const context=await browser.newContext({javaScriptEnabled:false});
 const page=await context.newPage();
 await page.goto('/cards/');
 await expect(page.locator('.set-tile')).toHaveCount(promoDirectory(catalog).sets.length);
 await page.getByRole('searchbox',{name:'Search cards',exact:true}).fill('Vegeta');
 await page.getByRole('searchbox',{name:'Search cards',exact:true}).press('Enter');
 await expect(page).toHaveURL(/\/cards\/all\/\?query=Vegeta$/);
 await context.close();
});
