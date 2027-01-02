import {test,expect} from '@playwright/test';
import {createDeck} from '../public/decks/store.js';
import {playtestDeck} from '../public/practice-deck.js';

async function signedIn(page, decks=[]){
 const user={id:'test-user',username:'player',displayName:'Player',memberId:'player'};
 const state={userId:user.id,version:1,data:{active:decks[0]?.id||null,decks}};
 await page.route('**/api/auth/session',route=>route.fulfill({json:{user}}));
 await page.route('**/api/forum?view=alerts',route=>route.fulfill({json:{notifications:0,messages:0}}));
 await page.route('**/api/decks',route=>{
  if(route.request().method()==='POST'){
   const body=route.request().postDataJSON();
   expect(body).toMatchObject({userId:user.id,version:state.version});
   state.data=body.data;
   state.version++;
  }
  return route.fulfill({json:state});
 });
 return state;
}

test('builder filters, sorts and edits exact search results while keeping the destination',async({page})=>{
 await signedIn(page,[createDeck('expanded')]);
 await page.route('**/assets/cards/**',route=>route.fulfill({path:'public/apple-touch-icon.png'}));
 await page.setViewportSize({width:800,height:1100});
 await page.goto('/decks/?view=builder');
 await page.locator('#cards-tab').click();
 const panel=page.locator('#browse-panel');
 const filter=panel.locator('#filter-toggle');
 await expect(panel.locator('#search-filters')).toBeHidden();
 await filter.click();
 await panel.locator('#destination').selectOption('cards');
 await panel.locator('#set').selectOption('Saiyan Saga');
 await panel.locator('#style').selectOption('Orange');
 await panel.locator('#type').selectOption('Drill');
 await expect(panel.locator('.rarity-option svg')).toHaveCount(7);
 await panel.locator('[value="Uncommon"]').click();
 await expect(panel.locator('#results')).toHaveText('7 cards');
 await expect(panel.locator('.card-art').first()).toHaveAttribute('aria-label',/Orange Lifting Drill/);
 await panel.locator('#search-order').click();
 await expect(panel.locator('.card-art').first()).toHaveAttribute('aria-label',/Orange Joint Restraint Drill/);
 await filter.click();
 await panel.getByRole('button',{name:'Remove Uncommon filter'}).click();
 await expect(panel.locator('#results')).toHaveText('8 cards');
 await panel.locator('#search-list').click();
 await expect(panel.locator('.browse-card h2').first()).toHaveText('Orange Focusing Drill');
 await panel.locator('#query').fill('#126');
 await expect(panel.locator('.add-card')).toHaveCount(1);
 await panel.locator('.add-card').click();
 await expect(panel.locator('.remove-card')).toHaveText('1 in deck');
 await panel.locator('.remove-card').click();
 await expect(panel.locator('.remove-card')).toHaveText('0 in deck');
 await expect(panel.locator('.remove-card')).toBeDisabled();
 await panel.locator('#clear-search-filters').click();
 await expect(panel.locator('#destination')).toHaveValue('cards');
 await expect(panel.locator('#query')).toHaveValue('');
 await expect(panel.locator('#applied-filters')).toBeHidden();
 await panel.locator('#search-grid').click();
 await expect(panel.locator('#card-grid')).toHaveAttribute('data-layout','grid');
 for(const width of [320,390,800,1101,1440]){
  await page.setViewportSize({width,height:900});
  await expect(panel).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 }
});

test('deck name and dropdowns show one red focus edge inside the field',async({page})=>{
 await page.route('**/assets/cards/**',route=>route.fulfill({path:'public/apple-touch-icon.png'}));
 await signedIn(page,[{...createDeck(),name:'Saiyan Goku Deck'}]);
 await page.goto('/decks/?view=builder');
 const name=page.locator('#deck-name');
 await expect(name).toHaveValue('Saiyan Goku Deck');
 await page.evaluate(()=>document.fonts.ready);
 async function checkEdge(field,focus){
  await field.scrollIntoViewIfNeeded();
  await field.blur();
  const idle=await field.evaluate(el=>getComputedStyle(el).borderTopColor);
  const before=await field.boundingBox();
  await focus();
  await expect(field).toBeFocused();
  await expect(field).toHaveCSS('border-top-color','rgb(202, 16, 51)');
  await expect(field).toHaveCSS('outline-color','rgb(202, 16, 51)');
  await expect(field).toHaveCSS('outline-width','2px');
  await expect(field).toHaveCSS('outline-offset','-2px');
  await expect(field).toHaveCSS('box-shadow','none');
  expect(await field.boundingBox()).toEqual(before);
  await field.press('Tab');
  await expect(field).not.toBeFocused();
  await expect(field).toHaveCSS('border-top-color',idle);
 }
 for(const width of [390,800,1280]){
  await page.setViewportSize({width,height:900});
  await checkEdge(name,()=>name.click());
 }
 await page.locator('#filter-toggle').click();
 for(const id of ['set','style','type','destination']){
  const dropdown=page.locator('#filters #'+id);
  await checkEdge(dropdown,()=>dropdown.focus());
 }
});

test('section banners follow Forums height and keep their own artwork',async({page})=>{
 const widths=[320,390,430,700,701,800,1440];
 const reference=new Map();
 await page.route('**/api/**',r=>r.fulfill({json:{
  user:null,articles:[],categories:[],sections:[],decks:[],page:1,hasMore:false,
  rooms:[],players:[],online:0,messages:[]
 }}));
 for(const [path,art] of [
  ['/forums/','frieza-goku'],['/cards/','vegito-super-buu'],
  ['/decks/','trunks-cell'],['/arena/','piccolo-gohan']
 ]){
  await page.goto(path,{waitUntil:'domcontentloaded'});
  const hero=page.locator('.ocg-hero');
  await expect(hero).toBeVisible();
  await expect(hero.locator('.ocg-hero-art')).toHaveCSS('background-image',new RegExp(art+'[.]webp'));
  await page.evaluate(()=>document.fonts.ready);
  for(const width of widths){
   await page.setViewportSize({width,height:850});
   const size=await hero.evaluate(el=>[el.clientHeight,el.scrollHeight,el.clientWidth,el.scrollWidth]);
   if(path==='/forums/')reference.set(width,size[0]);
   expect(size[0],path+' at '+width).toBe(reference.get(width));
   expect(size[1]).toBe(size[0]);
   expect(size[3]).toBe(size[2]);
  }
 }
});

for(const width of [390,1280])test(`home and builder work at ${width}`,async({page},testInfo)=>{
 await page.setViewportSize({width,height:900});
 const state=await signedIn(page);
 const story={id:7,title:'Deck builder update',body:'Try the latest deck tools.',author:'Editor',created_at:'2026-12-01T00:00:00Z'};
 await page.route('**/api/forum?view=news*',route=>route.fulfill({json:{articles:[story],page:1,hasMore:false}}));
 await page.route('**/api/decks?list=1*',route=>route.fulfill({json:{decks:[],page:1,hasMore:false}}));
 await page.goto('/');
 await expect(page.locator('#welcome')).toHaveText('Build Your DeckBattle Online');
 const homeStory=page.locator('#latest-track a.latest-story');
 await expect(homeStory.locator('h3')).toHaveText(story.title);
 await page.getByRole('link',{name:'View all news'}).click();
 await expect(page.locator('.latest-archive-grid h3')).toHaveText(story.title);
 await page.getByRole('link',{name:'Back to Latest News'}).click();
 await expect(page.locator('.news-archive')).toBeHidden();
 await expect(homeStory.locator('h3')).toBeVisible();
 if(width<760)await page.locator('#nav-toggle').click();
 await expect(page.locator('#site-navigation')).toBeVisible();
 await page.locator('#site-navigation').getByRole('link',{name:'Decks',exact:true}).click();
 await expect(page.locator('#public-tab')).toHaveAttribute('aria-current','page');
 await expect(page.locator('.pd-status')).toContainText('No public decks yet.');
 await page.locator('#builder-tab').click();
 await page.locator('#library-dialog [value=expanded]').check();
 await page.locator('#library-submit').click();
 await expect(page.locator('#builder-view')).toBeVisible();
 if(width<800)await page.locator('#cards-tab').click();
 await expect(page.locator('#card-grid article').first()).toBeVisible();
 await page.locator('#query').fill('Orange Standing');
 await expect(page.locator('#card-grid article')).toHaveCount(1);
 await page.locator('.add-card').click();
 await page.locator('.add-card').click();
 if(width<800)await page.locator('#deck-tab').click();
 await expect(page.locator('#life-count')).toHaveText('2');
 await page.locator('#deck-name').fill('Orange practice');
 await page.locator('#life-list').getByRole('button',{name:'Remove one Orange Standing Fist Punch',exact:true}).click();
 await expect(page.locator('#life-count')).toHaveText('1');
 await expect(page.locator('#save-status')).toHaveText('Saved');
 expect(state.data.decks).toMatchObject([{name:'Orange practice',cards:[{id:'saiyan-001-orange-standing-fist-punch',qty:1}]}]);
 await page.reload();
 await expect(page.locator('#deck-name')).toHaveValue('Orange practice');
 await expect(page.locator('#life-count')).toHaveText('1');
 await page.locator('#share-menu summary').click();
 const download=page.waitForEvent('download');
 await page.locator('#export-deck').click();
 expect((await download).suggestedFilename()).toBe('Orange-practice.json');
 const tools=page.locator('#tools-menu summary');
 await tools.click();
 await page.locator('#duplicate-deck').click();
 await expect(page.locator('#deck-name')).toHaveValue('Orange practice copy');
 await expect(page.locator('#save-status')).toHaveText('Saved');
 expect(state.data.decks).toHaveLength(2);
 await page.locator('#library-tab').click();
 const options=page.getByRole('button',{name:'Options for Orange practice copy'});
 await options.click();
 await page.locator('#tile-delete').click();await page.locator('#cancel-delete').click();
 await expect(options).toBeVisible();
 await options.click();
 await page.locator('#tile-delete').click();await page.locator('#confirm-delete').click();
 await expect(page.locator('#deck-gallery')).toBeVisible();
 await expect(page.locator('.deck-tile')).toHaveCount(1);
 await expect.poll(()=>state.data.decks.map(d=>d.name)).toEqual(['Orange practice']);
 await page.getByRole('link',{name:'Open Orange practice',exact:true}).click();
 await expect(page.locator('#deck-name')).toHaveValue('Orange practice');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
 await page.screenshot({path:testInfo.outputPath(`builder-${width}.png`),fullPage:true});
 await page.goto('/');
 await expect(homeStory.locator('h3')).toHaveText(story.title);
 await page.screenshot({path:testInfo.outputPath(`home-${width}.png`),fullPage:true});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
});

test('legacy room invites still reach the table',async({page})=>{
 const id='a'.repeat(32);await page.goto('/#'+id);await expect(page).toHaveURL(new RegExp('/arena/#'+id));await expect(page.locator('#room-code')).toHaveValue(id);
});

for(const source of ['account','browser'])test(`saved builder deck reaches tabletop importer from ${source}`,async({page})=>{
 const deck={...createDeck(),...playtestDeck(),name:'Playable test'};
 deck.personalities=deck.personalities.slice(0,3).concat(null,null);
 if(source==='account')await signedIn(page,[deck]);
 else{
  await page.route('**/api/auth/session',route=>route.fulfill({json:{user:null}}));
  await page.route('**/api/decks',route=>route.fulfill({status:401,json:{}}));
  await page.goto('/decks/?view=builder');
  await page.evaluate(async deck=>{
   const {STORAGE_KEY}=await import('/decks/store.js');
   localStorage.setItem(STORAGE_KEY,JSON.stringify({active:deck.id,decks:[deck]}));
  },deck);
 }
 await page.goto('/arena/');
 // Go through the lobby's actual import dialog without creating a remote room.
 const lobby=page.locator('#lobby-deck');
 await expect(lobby.locator('option',{hasText:deck.name})).toHaveCount(1);
 await lobby.selectOption('@import');
 await expect(page.locator('#deck-dialog')).toBeVisible();
 await page.locator('#builder-saved-decks').selectOption({label:deck.name});
 const result=await page.locator('#deck-text').evaluate(async input=>{
  const {parseDeck}=await import('/game.js');
  return parseDeck(JSON.parse(input.value));
 });
 expect(result.cards).toHaveLength(50);
 expect(result.personalities).toHaveLength(3);
 await page.locator('#submit-deck').click();
 await expect(page.locator('#deck-dialog')).toBeHidden();
 await expect(lobby).toHaveValue('@imported');
 await expect(lobby.locator('option:checked')).toHaveText(deck.name);
 await expect(page.locator('#lobby-deck-status')).toBeEmpty();
});

for (const width of [390, 1440]) test('Arena accessories stay with the selected deck at ' + width + 'px', async({page})=>{
 test.setTimeout(75000);
 const first=createDeck('expanded'),second=createDeck('expanded');
 const state=await signedIn(page,[first,second]);
 await page.setViewportSize({width,height:844});
 await page.route('**/assets/cards/**',route=>route.fulfill({path:'public/apple-touch-icon.png'}));
 await page.goto('/decks/?view=builder');
 const picker=page.locator('#accessory-picker'), strip=page.locator('#accessory-strip'), choices=page.locator('#accessory-options');
 const tab=slot=>picker.locator('[data-slot='+slot+'].directory-action');
 const choose=id=>choices.locator('.accessory-choice[value="'+id+'"]').click();
 await expect(strip.locator('button')).toHaveCount(3);
 await strip.locator('[data-slot=playmat]').click();
 await expect(picker).toBeVisible();
 expect(await picker.evaluate(dialog=>dialog.matches(':modal'))).toBe(width<=1100);
 await expect(page.locator('#browse-panel')).toBeHidden();
 await expect(choices.locator('.accessory-choice')).toHaveCount(12);
 await expect(tab('playmat')).toHaveAttribute('aria-pressed','true');
 expect(await tab('playmat').evaluate(b=>getComputedStyle(b,'::before').backgroundColor)).toBe('rgb(85, 91, 100)');
 expect(await picker.locator('.directory-action').evaluateAll(buttons=>buttons.map(b=>b.offsetHeight))).toEqual([44,44,44,44,44,44]);
 await choose('buu-candy');
 await page.keyboard.press('Escape');
 await expect(picker).toBeHidden();
 await expect(strip).toContainText('OCG Classic');
 await expect(strip).not.toContainText('Candy Rush');
 await page.locator('#customize-deck').click();
 await expect(choices.locator('.accessory-choice')).toHaveCount(9);
 await choose('score-gt');
 await tab('coin').click();
 await expect(choices.locator('.accessory-choice')).toHaveCount(9);
 // The reflections must follow the circular artwork, not the rectangular selection frame.
 for(const face of [choices.locator('.accessory-choice[value="four-star"] > span'),strip.locator('.coin-finish')]){
  await face.locator('img').evaluate(img=>img.decode());
  const finish=await face.evaluate(el=>{
   const image=el.querySelector('img').getBoundingClientRect();
   return ['::before','::after'].map(part=>{
    const layer=getComputedStyle(el,part);
    return layer.backgroundImage.includes('gradient') && layer.pointerEvents==='none' &&
     Math.abs(parseFloat(layer.width)-image.width)<1 && Math.abs(parseFloat(layer.height)-image.height)<1;
   });
  });
  expect(finish).toEqual([true,true]);
 }
 await choices.getByRole('button',{name:'Favorite Four-Star'}).click();
 await picker.locator('#accessory-favorites').click();
 await expect(choices.locator('.accessory-choice')).toHaveCount(1);
 await choose('four-star');
 await picker.locator('#accessory-favorites').click();
 await tab('playmat').click();
 await choose('gohan-strike');
 expect(state.version).toBe(1);
 await picker.locator('#accessory-apply').click();
 await expect.poll(()=>state.version).toBe(2);
 expect(state.data.decks[0]).toMatchObject({cardBack:'score-gt',coin:'four-star',playmat:'gohan-strike'});
 for(const key of ['cardBack','coin','playmat'])expect(state.data.decks[1][key]).toBeUndefined();
 await page.reload();
 await expect(strip).toContainText('Score GT');
 await expect(strip).toContainText('Four-Star');
 await expect(strip).toContainText('Gohan • Kamehameha');
 await strip.locator('[data-slot=coin]').click();
 await expect(choices.getByRole('button',{name:'Favorite Four-Star'})).toHaveAttribute('aria-pressed','true');
 await picker.locator('#accessory-reset').click();
 await picker.locator('#accessory-close').click();
 await expect(strip).toContainText('Four-Star');
 await strip.locator('[data-slot=cardBack]').click();
 await picker.locator('#accessory-reset').click();
 await picker.locator('#accessory-apply').click();
 await expect.poll(()=>state.version).toBe(3);
 for(const key of ['cardBack','coin','playmat'])expect(state.data.decks[0][key]).toBeUndefined();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.locator('#builder-back').click();
 await expect(page.locator('#deck-gallery')).toBeVisible();
 await expect(strip).toBeHidden();
});
