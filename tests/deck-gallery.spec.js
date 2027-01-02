import {test, expect} from '@playwright/test';
import {catalog} from '../public/cards/catalog.js';
import {portraitChoices} from '../public/arena-portraits.js';
import {decodeDeck} from '../public/decks/deck-code.js';
import {createDeck, snapshot} from '../public/decks/store.js';
import {readFile} from 'node:fs/promises';

const byId=new Map(catalog.map(c=>[c.id,c]));
const goku=byId.get('saiyan-158-goku');
const mastery=byId.get('trunks-144-red-style-mastery');
function sample(){
 const first=createDeck();first.name='Goku • Red Mastery';first.personalities[0]=snapshot(goku);first.mastery=snapshot(mastery);first.coverCardId=mastery.id;
 const second=createDeck();second.name='A very long deck name that must stay readable on a small phone screen';second.personalities[0]=snapshot(goku);
 const legacy=createDeck();legacy.name='Older deck';delete legacy.createdAt;delete legacy.updatedAt;delete legacy.coverCardId;
 return {active:first.id,decks:[first,second,legacy]};
}
async function account(page,data=sample()){
 const state={data:structuredClone(data),version:1,posts:0};
 await page.route('**/api/decks',async route=>{
  if(route.request().method()==='POST'){
   const body=route.request().postDataJSON();
   if(body.version!==state.version)return route.fulfill({status:409,json:{error:'Decks changed on another device.'}});
   state.data=structuredClone(body.data);state.version++;state.posts++;
  }
  await route.fulfill({json:{userId:'test-user',version:state.version,data:state.data,shares:Object.fromEntries(state.data.decks.filter(d=>d.visibility==='public').map(d=>[d.id,'share-'+d.id]))}});
 });
 await page.route('**/api/auth/session',route=>route.fulfill({json:{user:null}}));
 return state;
}
for(const width of [390,1440])test(`public decks reload at ${width}px independently of the account menu`,async({page})=>{
 await page.setViewportSize({width,height:844});
 const data={decks:[{title:'Tournament deck',author:'Kai',share_id:'abc',created_at:'2026-12-28',card_count:50,comments:0}],page:1,hasMore:false};
 const reads=[];
 page.on('request',request=>reads.push(new URL(request.url()).pathname));
 await page.route('**/api/auth/session',route=>route.fulfill({json:{user:null}}));
 await page.route('**/api/decks?list=1*',route=>route.fulfill({json:data}));
 const deck=page.locator('.pd-open');
 await page.goto('/decks/?view=public');
 await expect(deck).toHaveText('Tournament deck');
 const session=Promise.withResolvers(),directory=Promise.withResolvers();
 await page.route('**/api/auth/session',async route=>{
  await session.promise;
  await route.fulfill({json:{user:null}});
 });
 await page.route('**/api/decks?list=1*',async route=>{
  await directory.promise;
  await route.fulfill({json:data});
 });
 try{
  await page.reload({waitUntil:'domcontentloaded'});
  const loader=page.getByRole('status',{name:'Loading decks'});
  await expect(page.locator('.pd-results')).toHaveAttribute('aria-busy','true');
  await expect(page.locator('#deck-access')).toBeHidden();
  await expect(page.locator('body')).not.toContainText('Loading',{useInnerText:true});
  await expect.poll(()=>loader.evaluate(el=>getComputedStyle(el,'::before').opacity)).toBe('1');
  const heading=page.locator('.builder-heading');
  const initial=await heading.boundingBox();
  directory.resolve();
  await expect(deck).toBeVisible();
  await expect(heading).toBeVisible();
  expect(await heading.boundingBox()).toEqual(initial);
  await expect(loader).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(reads).not.toContain('/cards/catalog.js');
  expect(reads.filter(path=>path==='/api/decks')).toHaveLength(2);
 }finally{directory.resolve();session.resolve();}
});

for(const width of [320,390,768,800,820,821,960,1280,1440])test(`Arena, Circuit and all Decks tabs keep the Cards title position at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:900});
 await account(page);
 await page.route('**/api/decks?list=1*',route=>route.fulfill({json:{decks:[],page:1,hasMore:false}}));
 const title=page.locator('h1.page-wordmark img');
 async function position(){
  await expect(title).toBeVisible();
  const {x,y,height}=await title.boundingBox();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  return {x,y,height};
 }
 await page.goto('/cards/');
 const reference=await position();
 // The portrait and landscape Cards captures use 800 and 1280 CSS pixels.
 if(width===800||width===1280){
  const header=await page.locator('.site-header').boundingBox();
  const viewport=await page.evaluate(()=>document.documentElement.clientWidth);
  expect(reference.x).toBeCloseTo(viewport*(width===800 ? 0.03 : 0.045),1);
  expect(reference.y-header.y-header.height).toBeCloseTo(width===800 ? 30.21 : 35.63,1);
  expect(reference.height).toBeCloseTo(width===800 ? 52.58 : 66.74,1);
 }
 for(const path of ['/cards/saiyan-saga/','/arena/','/circuit/','/decks/?view=public']){
  await page.goto(path);
  expect(await position(),path).toEqual(reference);
 }
 await expect(page.locator('.directory-new')).toBeVisible();
 const tabs=page.locator('.deck-view-nav'),bounds=await tabs.boundingBox();
 for(const view of ['library','builder','library','public']){
  const tab=page.locator('#'+view+'-tab');
  await tab.click();
  await expect(tab).toHaveAttribute('aria-current','page');
  if(view==='library')await expect(page.locator('.deck-tile')).toHaveCount(3);
  if(view==='builder')await expect(page.locator('#builder-view')).toBeVisible();
  if(view==='public')await expect(page.locator('.directory-new')).toBeVisible();
  expect(await position(),view).toEqual(reference);
  expect(await tabs.boundingBox(),view).toEqual(bounds);
  if(view==='library'){
   const columns=await page.locator('#deck-tiles').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length);
   expect(columns).toBe(width<=680?2:width<=1100?3:4);
  }
 }
});

for(const width of [390,1281,1600])test(`Cards and Decks share a solid red line and tab at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:900});
 await account(page);
 await page.route('**/api/decks?list=1*',route=>route.fulfill({json:{decks:[],page:1,hasMore:false}}));
 async function decal(selector){
  const panel=page.locator(selector);
  await expect(panel).toBeVisible();
  return panel.evaluate(el=>{
   const style=getComputedStyle(el,'::after');
   return {color:style.backgroundColor,image:style.backgroundImage,shape:style.clipPath,
    height:parseFloat(style.height),fullWidth:Math.abs(parseFloat(style.width)-el.getBoundingClientRect().width)<.1};
  });
 }
 await page.goto('/cards/');
 const red=await decal('#card-tools');
 expect(red.color).toBe('rgb(215, 16, 54)');
 expect(red.image).toBe('none');
 expect(red.fullWidth).toBe(true);
 expect(red.height).toBeCloseTo(Math.max(8,width/100),1);
 // Four corners for the line and four for the attached trapezoid, with no cutouts.
 expect(red.shape).toMatch(/^polygon\(/);
 expect(red.shape.split(',')).toHaveLength(8);
 await page.goto('/decks/?view=public');
 expect(await decal('.directory-toolbar')).toEqual(red);
 await page.goto('/decks/?view=builder');
 await page.locator('#builder-view').waitFor();
 expect(await decal('.builder-topbar')).toEqual(red);
 if(await page.locator('#cards-tab').isVisible())await page.locator('#cards-tab').click();
 expect(await decal('.search-tools')).toEqual(red);
});

for(const width of [390,800,1280])test(`Cards and Public Decks use one red field edge at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:900});
 await page.route('**/api/auth/session',route=>route.fulfill({json:{user:null}}));
 await page.route('**/api/decks?list=1*',route=>route.fulfill({json:{decks:[],page:1,hasMore:false}}));
 for(const [url,wrapper,sort] of [['/cards/','#card-search','#sort'],['/decks/?view=public','.directory-search','#directory-sort']]){
  await page.goto(url);
  const search=page.locator(wrapper),input=search.locator('input');
  for(const field of [search,page.locator(sort)]){
   const control=field===search?input:field;
   // The directory hides its search field until its module has initialized.
   await expect(control).toBeVisible();
   await expect(field).toHaveCSS('border-radius','7px');
   await control.focus();
   await expect(control).toBeFocused();
   await expect(field).toHaveCSS('outline-color','rgb(202, 16, 51)');
   await expect(field).toHaveCSS('outline-style','solid');
   await expect(field).toHaveCSS('outline-width','2px');
   await expect(field).toHaveCSS('outline-offset','-2px');
   await expect(field).toHaveCSS('border-top-color','rgb(202, 16, 51)');
   await expect(field).toHaveCSS('box-shadow','none');
   if(field===search)await expect(input).toHaveCSS('outline-style','none');
  }
  await expect(search).toHaveCSS('outline-style','none');
 }
});

test('deck filtering keeps the previous tiles steady and recovers after a failed request',async({page})=>{
 const response=Promise.withResolvers();
 let state='ready';
 await page.route('**/api/auth/session',route=>route.fulfill({json:{user:null}}));
 await page.route('**/api/decks?list=1*',async route=>{
  if(state==='offline'){
   await response.promise;
   return route.fulfill({status:500,json:{error:'Unavailable'}});
  }
  return route.fulfill({json:{decks:[{title:'Current deck',author:'Kai',share_id:'id',card_count:50,comments:0}],page:1}});
 });
 await page.goto('/decks/');
 const row=page.locator('.pd-open');
 await expect(row).toBeVisible();
 await page.getByRole('button',{name:'Filters',exact:true}).click();
 const before=await row.boundingBox();
 state='offline';
 await page.getByRole('combobox',{name:'Filter by style'}).selectOption('Blue');
 await expect(page.locator('#deck-loading')).toBeVisible();
 expect(await row.boundingBox()).toEqual(before);
 response.resolve();
 const retry=page.getByRole('button',{name:'Try again'});
 await expect(retry).toBeVisible();
 await expect(page.locator('#deck-loading')).toBeHidden();
 state='ready';
 await retry.click();
 await expect(row).toBeVisible();
 await expect(page.locator('.pd-results')).not.toHaveAttribute('aria-busy','true');
});

test('a signed-out builder opens login without fetching the card catalog',async({page})=>{
 const modules=[];
 page.on('request',request=>modules.push(new URL(request.url()).pathname));
 await page.route('**/api/auth/session',route=>route.fulfill({json:{user:null}}));
 await page.route('**/api/decks',route=>route.fulfill({status:401,json:{}}));
 await page.goto('/decks/?view=builder&new=1');
 await expect(page.getByRole('heading',{name:'Log in to create decks'})).toBeVisible();
 await expect(page.locator('#deck-access a').first()).toHaveAttribute('href',/next=%2Fdecks%2F%3Fview%3Dbuilder%26new%3D1/);
 expect(modules).not.toContain('/cards/catalog.js');
 expect(modules).not.toContain('/decks/decks.js');
});

test('a failed deck module offers a page reload instead of an endless spinner',async({page})=>{
 await page.route('**/api/auth/session',route=>route.fulfill({json:{user:null}}));
 await page.route('**/api/decks?list=1*',route=>route.fulfill({json:{decks:[],page:1}}));
 await page.route('**/decks/directory.js*',route=>route.abort(),{times:1});
 await page.goto('/decks/');
 const retry=page.getByRole('button',{name:'Try again'});
 await expect(retry).toBeVisible();
 await expect(page.locator('.page-loader')).toHaveCount(0);
 await retry.click();
 await expect(page.locator('.pd-status')).toContainText('No public decks yet.');
});

test('logout while private decks are loading keeps the workspace closed',async({page})=>{
 const response=Promise.withResolvers(),started=Promise.withResolvers();
 await page.route('**/api/auth/session',route=>route.fulfill({json:{user:null}}));
 await page.route('**/api/decks',async route=>{
  started.resolve();
  await response.promise;
  await route.fulfill({json:{userId:'member',version:1,data:sample()}}).catch(()=>{});
 });
 await page.goto('/decks/?view=library');
 await started.promise;
 await page.evaluate(()=>window.dispatchEvent(new Event('dragon:auth-signed-out')));
 response.resolve();
 await expect(page.locator('#deck-access')).toBeVisible();
 await expect(page.locator('#deck-workspace')).toBeHidden();
 await expect(page.locator('.deck-tile')).toHaveCount(0);
});

for(const signedIn of [false,true])test(`Decks opens the public directory first when signed ${signedIn?'in':'out'}`,async({page})=>{
 await page.setViewportSize({width:signedIn?1280:390,height:844});
 const user=signedIn?{id:'test-user',username:'reader'}:null;
 let privateLoads=0;
 await page.route('**/api/auth/session',route=>route.fulfill({json:{user}}));
 await page.route('**/api/forum?*',route=>route.fulfill({json:{notifications:[]}}));
 await page.route('**/api/decks',route=>{privateLoads++;return route.abort();});
 await page.route('**/api/decks?list=1*',route=>route.fulfill({json:{decks:[],page:1,hasMore:false}}));
 await page.goto('/decks/');
 const tabs=page.locator('.deck-view-nav'),current=tabs.locator('[aria-current=page]');
 await expect(current).toHaveText('Public Decks');
 await current.hover();
 await expect(current).toHaveCSS('color','rgb(255, 255, 255)');
 await expect(current).toHaveCSS('text-transform','none');
 await expect(current).toHaveCSS('font-family',/JetBrains Sans/);
 await expect(current).toHaveCSS('font-weight','600');
 await expect(current).toHaveCSS('letter-spacing','normal');
 expect(await current.evaluate(el=>{
   const style=getComputedStyle(el),line=getComputedStyle(el,'::after');
   return [Number.isInteger(parseFloat(style.fontSize)),line.height,line.backgroundColor];
 })).toEqual([true,'3px','rgb(255, 74, 94)']);
 await expect(page.locator('.directory-new')).toHaveAttribute('href','/decks/?view=builder&new=1');
 await expect(page.locator('#public-gallery .pd-status')).toContainText('No public decks yet');
 await expect(page.locator('#deck-access')).toBeHidden();
 expect(privateLoads).toBe(0);
});
test('public deck format survives pagination and resets the page without clearing other filters',async({page})=>{
 await page.setViewportSize({width:800,height:1000});
 await page.route('**/api/auth/session',route=>route.fulfill({json:{user:null}}));
 const row={share_id:'red',title:'Goku',author:'Player',style:'Red',created_at:'2026-12-24',comments:0,topic_id:1,card_count:50};
 let query;
 await page.route('**/api/decks?list=1*',route=>{
  query=Object.fromEntries(new URL(route.request().url()).searchParams);
  const format={z:'Focused Z',gt:'Focused GT'}[query.format]||'Expanded';
  const decks=query.format==='expanded'?[]:[{...row,format}];
  return route.fulfill({json:{decks,page:Number(query.page||1),hasMore:query.format==='z'&&!query.page}});
 });
 await page.goto('/decks/?view=public&q=Goku&style=Red&format=z&sort=name');
 const filter=page.getByRole('combobox',{name:'Filter by format'});
 const base={view:'public',q:'Goku',style:'Red',sort:'name'};
 function checkQuery(extra){
  expect(query).toEqual({list:'1',...base,...extra});
  expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual({...base,...extra});
 }
 await expect(filter.locator('option:checked')).toHaveText('Focused Z');
 await page.getByRole('button',{name:/Load more/i}).click();
 await expect(page.locator('article.pd-row')).toHaveCount(2);
 expect(query).toEqual({list:'1',...base,format:'z',page:'2'});
 expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual({...base,format:'z'});
 await filter.selectOption({label:'Focused GT'});
 await expect(page.locator('article.pd-row')).toHaveCount(1);
 await expect(page.locator('.pd-by')).toContainText('Focused GT');
 checkQuery({format:'gt'});
 await filter.selectOption({label:'Expanded'});
 await expect(page.locator('.pd-status')).toContainText('No matching decks');
 checkQuery({format:'expanded'});
 await filter.selectOption({label:'All formats'});
 await expect(page.locator('.pd-open')).toHaveText('Goku');
 checkQuery({});
 await page.goto('/decks/?view=public&format=expanded');
 await expect(page.locator('.pd-status')).toContainText('No matching decks');
});
for(const width of [390,1280])test(`public directory only shows a QR code after opening a deck at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:844});
 const decks=sample().decks.slice(0,2).map(deck=>({...deck,visibility:'public'}));
 const rows=decks.map((deck,i)=>({
  share_id:'share-'+i,title:deck.name,format:'Focused Z',author:'Dragon Ball OCG',created_at:'2026-12-24T12:00:00Z',
  style:deck.mastery?mastery.style:'Non-Tokui-Waza',mastery:deck.mastery?mastery:null,card_count:deck.mastery?2:1,comments:0,topic_id:i+1
 }));
 const unexpected=[];
 await page.route('**/api/**',route=>{
  const request=route.request(),{pathname,searchParams}=new URL(request.url());
  if(request.method()==='GET'){
   if(pathname==='/api/arena-lobby' && searchParams.get('presence')==='1')return route.fulfill({status:204});
   if(pathname==='/api/auth/session')return route.fulfill({json:{user:null}});
   if(pathname==='/api/decks'&&searchParams.get('list')==='1')return route.fulfill({json:{decks:rows,page:1,hasMore:false}});
   const index=rows.findIndex(row=>row.share_id===searchParams.get('share'));
   if(pathname==='/api/decks'&&index>=0)return route.fulfill({json:{deck:decks[index]}});
  }
  unexpected.push(request.method()+' '+request.url());
  return route.abort();
 });
 await page.goto('/decks/');
 const gallery=page.locator('#public-gallery'),list=gallery.locator('article.pd-row');
 await expect(list).toHaveCount(decks.length);
 await expect(list.first().locator('.pd-emblem img')).toHaveAttribute('src','/assets/deck-covers/red.webp');
 await expect(list.first().locator('.pd-by')).toContainText('Dragon Ball OCG');
 await expect(gallery.getByRole('button',{name:/QR code/i})).toHaveCount(0);
 await expect(list.first().locator('.pd-by')).toContainText('Focused Z');
 await expect(list.first().locator('.pd-count')).toHaveText('2');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 for(const index of [1,0]){
  const row=list.nth(index);
  await expect(row.locator('.pd-comments')).toHaveAttribute('href','/forums/topic/'+rows[index].topic_id);
  await row.locator('.pd-open').click();
  const detail=page.locator('#shared-deck .pd-detail');
  await expect(detail.locator('.pd-title h2')).toHaveText(decks[index].name);
  const image=detail.locator('.pd-qr-image'),download=detail.locator('a[download]');
  await expect(image).toBeVisible();
  await expect(download).toBeVisible();
  await detail.getByRole('button',{name:/Enlarge Deck QR/}).click();
  const zoom=page.locator('.pd-qr-zoom');
  await expect(zoom).toBeVisible();
  expect(await zoom.locator('img').getAttribute('src')).toBe(await image.getAttribute('src'));
  await page.keyboard.press('Escape');
  await expect(zoom).toHaveCount(0);
  await expect(detail).toBeVisible();
  await expect(download).toHaveAttribute('download',/\.png$/i);
  expect(await download.getAttribute('href')).toBe(await image.getAttribute('src'));
  await expect(detail.getByRole('link',{name:'Add to My Decks'})).toHaveAttribute('href','/decks/?view=library&copy='+rows[index].share_id);
  // Decode the visible image so a stale QR from a different row fails the test.
  const code=await image.evaluate(async img=>{
   await img.decode();
   const {default:jsQR}=await import('/decks/vendor/jsQR.js');
   const canvas=document.createElement('canvas');
   canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
   const ctx=canvas.getContext('2d');
   ctx.drawImage(img,0,0);
   const {data,width,height}=ctx.getImageData(0,0,canvas.width,canvas.height);
   return jsQR(data,width,height)?.data;
  });
  const selected=await decodeDeck(code,catalog);
  expect(selected.name).toBe(decks[index].name);
  expect(selected.mastery?.id).toBe(decks[index].mastery?.id);
  await page.locator('#shared-deck .pd-back').click();
  await expect(row).toBeVisible();
 }
 expect(unexpected).toEqual([]);
});
test('My Decks grid and list selections match the active tab',async({page})=>{
 await page.setViewportSize({width:800,height:1050});
 await account(page);
 await page.goto('/decks/?view=library');
 await expect(page.locator('.deck-tile')).toHaveCount(3);
 const tab=page.locator('.deck-view-nav [aria-current=page]');
 const gray=await tab.evaluate(el=>getComputedStyle(el,'::before').backgroundColor);
 expect(gray).toBe('rgb(85, 91, 100)');
 for(const view of ['list','grid']){
  const button=page.locator('#gallery-'+view);
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed','true');
  await expect(button).toHaveCSS('background-color',gray);
  await expect(button).toHaveCSS('color','rgb(255, 255, 255)');
 }
});
for(const width of [360,390,768,1280])test(`deck gallery and builder persist avatars and share at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:850});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const state=await account(page);
 await page.goto('/decks/?view=library');
 await expect(page.locator('.deck-tile')).toHaveCount(3);
 await expect(page.locator('.deck-tile-meta').filter({hasText:'2 cards · Focused Z · Private'})).toHaveCount(1);
 const choices=portraitChoices(goku);
 const base=choices[0],ssj=choices.find(c=>c.id==='goku-ssj-z'),ssj4=choices.find(c=>c.id==='goku-ssj4-gt');
 const tile=page.getByRole('link',{name:'Open Goku • Red Mastery',exact:true});
 await expect(tile.locator('.pd-face img')).toHaveAttribute('src',base.url);
 await expect(tile.locator('.directory-cover .pd-emblem img')).toHaveAttribute('src','/assets/deck-covers/red.webp');
 await expect(tile.locator('.pd-emblem')).toBeVisible();
 await expect(tile.locator('.deck-visibility')).toBeHidden();
 await expect(tile.locator('.deck-tile-copy')).toHaveCSS('text-align','center');
 const coverBox=await tile.locator('.directory-cover').boundingBox();
 const faceBox=await tile.locator('.pd-face').boundingBox();
 expect(faceBox.width).toBeCloseTo(coverBox.width,0);
 expect(faceBox.height).toBeCloseTo(coverBox.width*.8,0);
 await expect(tile.locator('.pd-face img')).toHaveAttribute('loading','lazy');
 await expect(tile.locator('.pd-face img')).toHaveAttribute('srcset',/\/hd\/goku\.webp 512w/);
 await expect(page.locator('#builder-view')).toBeHidden();
 expect(state.posts).toBe(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await expect.poll(()=>page.locator('.deck-tile img').evaluateAll(images=>images.every(img=>img.complete&&img.naturalWidth>0))).toBe(true);
 await page.screenshot({path:`test-results/decks-gallery-${width}.png`,fullPage:true});
 await page.getByRole('button',{name:'List view',exact:true}).click();
 await expect(page.locator('#deck-tiles')).toHaveAttribute('data-layout','list');
 await expect(tile.locator('.deck-visibility')).toBeVisible();
 await expect(tile.locator('.pd-emblem')).toBeHidden();
 await expect(page.locator('.avatar-edit')).toHaveCount(0);
 const edit=page.getByRole('button',{name:'Options for Goku • Red Mastery',exact:true});
 await edit.click();
 await page.locator('#tile-actions-dialog').getByRole('button',{name:'Change avatar',exact:true}).click();
 const picker=page.locator('#cover-dialog');
 await expect(picker).toBeVisible();
 await expect(picker.locator('.cover-choice')).toHaveCount(choices.length);
 await expect(picker.locator('img[srcset]')).toHaveCount(0);
 await expect(picker.locator('[aria-pressed=true] img')).toHaveAttribute('src',base.url);
 expect(await picker.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 await picker.getByRole('button',{name:'Use '+ssj.label+' as deck avatar',exact:true}).click();
 await expect(edit).toBeFocused();
 await expect(tile.locator('.pd-face img')).toHaveAttribute('src',ssj.url);
 await expect.poll(()=>state.data.decks[0].avatarId).toBe(ssj.id);
 expect(state.data.decks[1].avatarId).toBeUndefined();
 await page.getByRole('button',{name:'Grid view',exact:true}).click();
 await page.locator('#deck-sort').selectOption('name');
 await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
 await page.getByRole('link',{name:'Open Goku • Red Mastery',exact:true}).click();
 await expect(page.locator('#builder-view')).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>scrollY)).toBe(0);
 await expect(page.locator('#builder-cover img')).toHaveAttribute('src',ssj.url);
 await page.locator('#choose-cover').click();
 await expect(picker.locator('[aria-pressed=true] img')).toHaveAttribute('src',ssj.url);
 await picker.getByRole('button',{name:'Use '+ssj4.label+' as deck avatar',exact:true}).click();
 await expect(page.locator('#save-status')).toHaveText('Saved');
 expect(state.data.decks[0].avatarId).toBe(ssj4.id);
 expect(state.data.decks[0].coverCardId).toBeUndefined();
 await page.reload();
 await expect(page.locator('#builder-cover img')).toHaveAttribute('src',ssj4.url);
 await expect.poll(()=>page.locator('#builder-cover img').evaluate(img=>img.complete&&img.naturalWidth>0)).toBe(true);
 await page.screenshot({path:`test-results/decks-builder-${width}.png`,fullPage:true});
 if(width<=1000){
  await expect(page.locator('.site-footer')).toBeHidden();
  const face=tab=>page.locator(tab).evaluate(button=>getComputedStyle(button,'::before').backgroundColor);
  const active='rgb(85, 91, 100)';
  expect(await face('#deck-tab')).toBe(active);
  expect(await face('#cards-tab')).not.toBe(active);
  for(const tab of ['#deck-tab','#cards-tab']){
   await expect(page.locator(tab)).toHaveCSS('height','44px');
   await expect(page.locator(tab)).toHaveCSS('color','rgb(255, 255, 255)');
   await expect(page.locator(tab)).toHaveCSS('text-transform','uppercase');
  }
  expect((await page.locator('#deck-tab').boundingBox()).width).toEqual((await page.locator('#cards-tab').boundingBox()).width);
  await page.locator('#cards-tab').click();
  await expect(page.locator('#browse-panel')).toBeVisible();
  await expect(page.locator('#deck-panel')).toBeHidden();
  expect(await face('#cards-tab')).toBe(active);
  expect(await face('#deck-tab')).not.toBe(active);
 }
 await page.locator('#destination').selectOption('mastery');
 await expect(page.locator('#type')).toHaveValue('Mastery');
 await page.locator('#query').fill('Red Style Mastery');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 if(width<=1000)await page.locator('#deck-tab').click();
 await page.locator('#share-menu summary').click();
 await expect(page.locator('#share-deck')).toBeDisabled();
 await page.locator('#deck-visibility').selectOption('public');
 await expect(page.locator('#share-deck')).toBeEnabled();
 await page.screenshot({path:`test-results/decks-share-${width}.png`,fullPage:true});
 await page.keyboard.press('Escape');
 await expect(page.locator('#share-menu')).not.toHaveAttribute('open','');
 await page.locator('#share-menu summary').click();
 await page.locator('#export-deck-image').click();
 await expect(page.locator('#deck-image-preview canvas')).toBeVisible({timeout:15000});
 await expect(page.locator('#download-deck-image')).toBeVisible();
 const download=page.waitForEvent('download');await page.locator('#download-deck-image').click();const image=await download;
 await page.locator('#close-deck-image').click();
 await page.locator('#library-tab').click();
 await expect(page).toHaveURL(/\/decks\/\?view=library$/);
 await expect(page.locator('.deck-view-nav [aria-current=page]')).toHaveText('My Decks');
 await page.getByRole('button',{name:'Import QR Code',exact:true}).click();
 await page.locator('#deck-image-file').setInputFiles({name:image.suggestedFilename(),mimeType:'image/png',buffer:await readFile(await image.path())});
 await expect(page.locator('#confirm-image-import')).toBeVisible();
 await page.locator('#confirm-image-import').click();
 await expect(page.locator('#builder-view')).toBeVisible();
 await expect(page.locator('#save-status')).toHaveText('Saved');
 expect(state.data.decks).toHaveLength(4);expect(state.data.decks[3].visibility).toBe('private');
 expect(state.data.decks[3].avatarId).toBe(ssj4.id);
 await page.locator('#library-tab').click();
 await expect(page.locator('.deck-tile')).toHaveCount(4);
 expect(errors).toEqual([]);
});
test('a deck without a personality displays a portrait-scale Dragon Ball with the same cover fade',async({page})=>{
 const empty=createDeck('expanded'),kai=createDeck('expanded');
 kai.name='West Kai';
 kai.personalities[0]=snapshot(byId.get('cosmic-anthology-ca1-supreme-west-kai'));
 const state=await account(page,{active:empty.id,decks:[empty,kai]});
 await page.goto('/decks/?view=library');
 const open=page.getByRole('link',{name:'Open Untitled deck',exact:true});
 const ball=open.locator('.pd-placeholder');
 const character=page.getByRole('link',{name:'Open West Kai',exact:true}).locator('.pd-art img');
 await expect(character).toHaveAttribute('src','/arena/portraits/supreme-west-kai.webp');
 const fade=await character.evaluate(img=>getComputedStyle(img.parentElement).maskImage);
 expect(fade).toContain('linear-gradient');
 const asset='/assets/default-avatar-deck-ball.webp';
 await expect(ball).toHaveAttribute('src',asset);
 const alpha=await ball.evaluate(async img=>{
  await img.decode();
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=64;
  const ctx=canvas.getContext('2d');
  ctx.drawImage(img,0,0,64,64);
  return [[4,4],[59,4],[4,59],[59,59],[32,32]].map(([x,y])=>ctx.getImageData(x,y,1,1).data[3]);
 });
 expect(alpha).toEqual([0,0,0,0,255]);
 for(const width of [390,800,1440]){
  await page.setViewportSize({width,height:960});
  const box=await ball.boundingBox(),face=await open.locator('.pd-face').boundingBox();
  const diameter=Math.min(box.width,box.height);
  expect(diameter).toBeGreaterThan((await character.boundingBox()).height*.85);
  expect(diameter).toBeLessThanOrEqual(face.height);
  expect(box.x+box.width/2).toBeCloseTo(face.x+face.width/2,0);
  expect(box.y+box.height/2).toBeCloseTo(face.y+face.height/2,0);
  await expect(ball).toHaveCSS('object-fit','contain');
  await expect(ball).toHaveCSS('mask-image',fade);
 }
 await page.locator('#gallery-list').click();
 await expect(ball).toBeVisible();
 await expect(ball).toHaveCSS('mask-image','none');
 await open.click();
 await expect(page.locator('#builder-cover .pd-placeholder')).toHaveAttribute('src',asset);
 await expect(page.locator('#builder-cover .pd-placeholder')).toHaveCSS('mask-image',fade);
 expect(state.posts).toBe(0);
});

test('My Decks replaces a legacy level-one cover and remembers separate Supreme West Kai and Piccolo avatars',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const deck=createDeck();
 deck.name='West Kai';
 deck.tokui='Orange';
 deck.personalities[0]=snapshot(byId.get('cosmic-anthology-ca1-supreme-west-kai'));
 deck.coverCardId=deck.personalities[0].id;
 const piccolo=createDeck();
 piccolo.name='Piccolo';
 piccolo.personalities[0]=snapshot(byId.get('saiyan-161-piccolo'));
 const state=await account(page,{active:deck.id,decks:[deck,piccolo]});
 await page.goto('/decks/?view=library');
 const face=d=>page.getByRole('link',{name:'Open '+d.name,exact:true}).locator('.pd-face');
 const image=face(deck).locator('img');
 await expect(image).toHaveAttribute('src','/arena/portraits/supreme-west-kai.webp');
 await expect(image).toHaveAttribute('srcset',/\/hd\/supreme-west-kai\.webp/);
 await expect(face(deck)).toHaveCSS('--character-color','#f29216');
 await page.getByRole('button',{name:'Options for West Kai'}).click();
 await page.locator('#tile-actions-dialog').getByRole('button',{name:'Change avatar',exact:true}).click();
 const picker=page.locator('#cover-dialog');
 await expect(picker.locator('[aria-pressed=true] img')).toHaveAttribute('src',await image.getAttribute('src'));
 await page.keyboard.press('Escape');
 expect(state.posts).toBe(0);

 const saved=d=>state.data.decks.find(item=>item.id===d.id);
 for(const d of [deck,piccolo]){
  const choices=portraitChoices(d.personalities[0]);
  expect(choices.length).toBeGreaterThan(1);
  const alternate=choices[1];
  await expect(page.locator('.avatar-edit')).toHaveCount(0);
  await page.getByRole('button',{name:'Options for '+d.name,exact:true}).click();
  await page.locator('#tile-actions-dialog').getByRole('button',{name:'Change avatar',exact:true}).click();
  await expect(picker.locator('.cover-choice')).toHaveCount(choices.length);
  await expect(picker.locator('[aria-pressed=true] img')).toHaveAttribute('src',choices[0].url);
  await picker.getByRole('button',{name:'Use '+alternate.label+' as deck avatar',exact:true}).click();
  await expect.poll(()=>saved(d).avatarId).toBe(alternate.id);
  expect(saved(d).coverCardId).toBeUndefined();
  await expect(face(d).locator('img')).toHaveAttribute('src',alternate.url);
 }
 await page.reload();
 for(const d of [deck,piccolo]){
  const alternate=portraitChoices(d.personalities[0])[1];
  const portrait=face(d).locator('img');
  await expect(portrait).toHaveAttribute('src',alternate.url);
  await expect.poll(()=>portrait.evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
 }
});

test('My Decks accepts the 100th deck and stops further creation or duplication',async({page})=>{
 await page.setViewportSize({width:800,height:1100});
 const decks=Array.from({length:99},(_,i)=>({...createDeck('expanded'),name:'Deck '+(i+1)}));
 const state=await account(page,{active:null,decks});
 const start=async()=>{
  await page.locator('#new-menu summary').click();
  await page.locator('#new-deck').click();
 };
 await page.goto('/decks/?view=library');
 await start();
 await page.locator('#library-fields [value=expanded]').check();
 await page.locator('#library-submit').click();
 await expect(page.locator('#save-status')).toHaveText('Saved');
 expect(state.data.decks).toHaveLength(100);
 await page.locator('#library-tab').click();
 await start();
 await expect(page.locator('#builder-message')).toContainText('100 decks');
 await expect(page.locator('#library-dialog')).toBeHidden();
 await page.locator('.deck-tile-options').first().click();
 await page.locator('#tile-duplicate').click();
 await expect(page.locator('#builder-message')).toContainText('before duplicating');
 await expect(page.locator('.deck-tile')).toHaveCount(100);
 expect(state.posts).toBe(1);
});

test('empty accounts create, save, duplicate and delete decks without phantom decks',async({page})=>{
 await page.setViewportSize({width:390,height:850});
 const state=await account(page,{active:null,decks:[]});
 await page.goto('/decks/?view=library');await expect(page.locator('#empty-library')).toBeVisible();expect(state.posts).toBe(0);
 await page.locator('#empty-new-deck').click();
 expect(await page.locator('#library-close').evaluate(el=>getComputedStyle(el,'::before').color)).toBe('rgb(255, 255, 255)');
 await page.locator('#library-close').focus();
 await expect(page.locator('#library-close')).toHaveCSS('outline-style','none');
 await page.locator('#library-dialog [value=expanded]').check();
 await page.locator('#library-submit').click();
 await page.locator('#deck-name').fill('My first deck');
 await page.locator('#choose-cover').click();await expect(page.locator('#cover-empty')).toBeVisible();await page.locator('#close-cover').click();
 await page.locator('#save-deck').click();await expect(page.locator('#save-status')).toHaveText('Saved');
 expect(state.data.decks).toHaveLength(1);expect(state.data.decks[0].name).toBe('My first deck');
 await page.locator('#tools-menu summary').click();await page.locator('#duplicate-deck').click();await expect(page.locator('#deck-name')).toHaveValue('My first deck copy');
 await page.locator('#save-status').filter({hasText:'Saved'}).waitFor();
 await page.locator('#library-tab').click();await page.getByRole('button',{name:'Options for My first deck copy',exact:true}).click();await page.locator('#tile-delete').click();await page.locator('#cancel-delete').click();
 await expect(page.locator('.deck-tile')).toHaveCount(2);
 for(const name of ['My first deck copy','My first deck']){
  await page.getByRole('button',{name:'Options for '+name,exact:true}).click();await page.locator('#tile-delete').click();await page.locator('#confirm-delete').click();
 }
 await expect(page.locator('#empty-library')).toBeVisible();await expect.poll(()=>state.data.decks.length).toBe(0);
 await page.reload();await expect(page.locator('#empty-library')).toBeVisible();
});

test('public links wait for current edits to save and failed saves keep the local draft',async({page})=>{
 const data=sample();data.decks[0].visibility='public';
 await account(page,data);
 await page.goto('/decks/?view=builder&deck='+data.decks[0].id);
 await page.locator('#share-menu summary').click();await expect(page.locator('#share-deck')).toBeEnabled();
 let release;
 const pending=new Promise(resolve=>release=resolve);
 await page.route('**/api/decks',async route=>{
  if(route.request().method()!=='POST')return route.fallback();
  await pending;await route.fulfill({status:409,json:{error:'Decks changed on another device.'}});
 });
 await page.locator('#deck-name').fill('Unsaved changes');
 await page.locator('#share-menu summary').click();
 await expect(page.locator('#share-deck')).toBeDisabled();
 await expect(page.locator('#save-status')).toHaveText('Saving to account…');
 release();
 await expect(page.locator('#save-status')).toContainText('Decks changed on another device.');
 await expect(page.locator('#deck-name')).toHaveValue('Unsaved changes');
 await expect(page.locator('#export-deck')).toBeEnabled();
});

test('deck layouts group copies by type and keep the Sensei Deck separate',async({page})=>{
 await page.setViewportSize({width:800,height:1100});
 const data=sample(),deck=data.decks[0];
 const punch=catalog.find(c=>c.id==='saiyan-001-orange-standing-fist-punch');
 const ball=catalog.find(c=>c.id==='saiyan-015-earth-dragon-ball-1');
 deck.cards=[{...snapshot(punch),qty:2},{...snapshot(ball),qty:1}];
 deck.senseiDeck=[{...snapshot(punch),qty:1}];
 const state=await account(page,data);
 await page.route('**/assets/cards/**',route=>route.fulfill({path:'public/apple-touch-icon.png'}));
 await page.goto('/decks/?view=builder&deck='+deck.id);
 const list=page.locator('#life-list'),side=page.locator('#sensei-list');
 await expect(page.locator('#deck-total')).toHaveText('5 cards');
 await expect(list.locator('h3')).toHaveText(['Dragon Ball (1)','Physical Combat (2)']);
 await expect(side.locator('h3')).toHaveText('Physical Combat (1)');
 await expect(page.locator('#builder-grid')).toHaveAttribute('aria-pressed','true');
 await expect(list.locator('img').first()).toBeVisible();
 await page.locator('#builder-list').click();
 await expect(list.locator('img').first()).toBeHidden();
 await page.getByRole('button',{name:'Card grid',exact:true}).click();
 await expect(page.locator('#builder-grid')).toHaveCSS('background-color','rgb(85, 91, 100)');
 await expect(list.locator('img').first()).toBeVisible();
 await expect(list.locator('h3')).toHaveText(['Dragon Ball (1)','Physical Combat (2)']);
 expect(state.posts).toBe(0);
 await list.getByRole('button',{name:'Remove one '+punch.name}).click();
 await expect(list.locator('h3').last()).toHaveText('Physical Combat (1)');
 await expect(page.locator('#save-status')).toHaveText('Saved');
 await page.reload();
 await expect(page.locator('#builder-grid')).toHaveAttribute('aria-pressed','true');
 await expect(page.locator('#deck-total')).toHaveText('4 cards');
 await page.getByRole('button',{name:'Card list',exact:true}).click();
 await expect(page.locator('#builder-list')).toHaveCSS('background-color','rgb(85, 91, 100)');
 await list.getByRole('button',{name:'Add one '+punch.name}).click();
 await expect(list.locator('h3').last()).toHaveText('Physical Combat (2)');
 await expect(side.locator('h3')).toHaveText('Physical Combat (1)');
 await expect(page.locator('#save-status')).toHaveText('Saved');
});

test('account keeps card view and profile without loading a second deck library',async({page})=>{
 await page.route('**/assets/cards/**',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg"/>'}));
 let requested=false,notifications=0;
 const user={id:'member',displayName:'Reader',username:'reader',cardView:'v3'};
 await page.route('**/api/decks',route=>{requested=true;return route.abort();});
 await page.route('**/api/auth/session',route=>route.fulfill({json:{user}}));
 await page.route('**/api/forum?*',route=>{
  if(new URL(route.request().url()).searchParams.get('view')==='notifications')notifications++;
  return route.fulfill({json:{notifications:[]}});
 });
 await page.goto('/account/');
 await expect(page.locator('#overview')).toBeVisible();
 const nav=page.getByRole('navigation',{name:'Account settings'});
 await nav.getByRole('link',{name:'Card view'}).click();
 const view=page.getByRole('radiogroup',{name:'Card view'});
 const inactive=nav.getByRole('link',{name:'Overview',exact:true});
 const selected=nav.getByRole('link',{name:'Card view',exact:true});
 await expect(selected).toHaveCSS('color','rgb(255, 255, 255)');
 await inactive.hover();
 await expect(inactive).toHaveCSS('color',await selected.evaluate(el=>getComputedStyle(el).color));
 await expect(inactive).toHaveCSS('box-shadow','none');
 await expect(selected).toHaveCSS('box-shadow','none');
 const face=link=>link.evaluate(el=>getComputedStyle(el,'::before').backgroundColor);
 expect(await face(selected)).toBe('rgb(85, 91, 100)');
 expect(await face(inactive)).toBe('rgb(55, 59, 67)');
 const classic=view.getByRole('radio',{name:'Original Template',exact:true});
 const v3=view.getByRole('radio',{name:'Dragon Ball OCG Template',exact:true});
 await expect(view.getByRole('radio')).toHaveCount(2);
 const activeDesign=view.locator('label:has(input:checked)');
 const assertDesignColor=async()=>{
  await expect(activeDesign).toHaveCSS('background-color','rgb(202, 16, 51)');
  await expect(activeDesign).toHaveCSS('color','rgb(255, 255, 255)');
  await expect(view.locator('label:has(input:not(:checked))')).not.toHaveCSS('background-color','rgb(202, 16, 51)');
 };
 await assertDesignColor();
 await expect(view.locator('img').first()).toHaveAttribute('src','/assets/cards/restored/saiyan-002-orange-one-knuckle-punch.webp?view=classic');
 await expect(view.locator('img').last()).toHaveAttribute('src','/assets/cards/saiyan-002-orange-one-knuckle-punch.webp');
 await expect(view).toHaveAccessibleDescription(/Cards awaiting conversion keep their restored image/);
 await expect(v3).toBeChecked();
 await page.route('**/api/auth/card-view',route=>{
  const expected=user.cardView==='classic'?'v3':'classic';
  expect(route.request().postDataJSON()).toEqual({userId:user.id,cardView:expected});
  user.cardView=expected;
  return route.fulfill({json:{userId:user.id,cardView:expected}});
 });
 await classic.check();
 await expect(page.locator('#card-view [role=status]')).toHaveText('Card view saved.');
 await expect(classic).toBeChecked();
 await assertDesignColor();
 await page.reload();
 await nav.getByRole('link',{name:'Card view'}).click();
 await expect(classic).toBeChecked();
 await v3.check();
 await expect(page.locator('#card-view [role=status]')).toHaveText('Card view saved.');
 await expect(v3).toBeChecked();
 await page.route('**/api/auth/card-view',route=>route.fulfill({status:409,json:{error:'Could not save card view.'}}),{times:1});
 await classic.click();
 await expect(page.locator('#card-view [role=status]')).toHaveText('Could not save card view.');
 await expect(v3).toBeChecked();
 await expect(classic).toBeEnabled();
 await nav.getByRole('link',{name:'Profile',exact:true}).click();
 await expect(page.locator('#community-profile')).toBeVisible();
 await expect(page.locator('#my-decks,#account-decks')).toHaveCount(0);
 expect(requested).toBe(false);
 expect(notifications).toBe(0);
 await nav.getByRole('link',{name:'Notifications'}).click();
 await expect(page.locator('#account-notifications')).toContainText('No notifications yet.');
 expect(notifications).toBe(1);
});

test('restored deck views retire old Score URLs without changing saved decks',async({page})=>{
 const data=sample(),deck=data.decks[0];
 const first=byId.get('saiyan-001-orange-standing-fist-punch');
 const last=byId.get('saiyan-200-cutting-the-tail');
 const next=byId.get('saiyan-201-the-tail-grows-back');
 const restored=card=>'/assets/cards/restored/'+card.id+'.webp';
 deck.personalities[0].image='/assets/cards/classic/'+goku.id+'.webp';
 deck.cards=[first,last,next].map(c=>({...snapshot(c),qty:1}));
 deck.cards[0].image='/assets/cards/classic/'+first.id+'.webp';
 const state=await account(page,data);
 await page.route('**/api/auth/session',route=>route.fulfill({json:{user:{id:'test-user',username:'reader',cardView:'classic'}}}));
 await page.route('**/api/forum?*',route=>route.fulfill({json:{notifications:[]}}));
 await page.goto('/decks/?view=builder&deck='+deck.id);
 const preview=card=>page.locator('#life-list').getByRole('button',{name:'Preview '+card.name,exact:true});
 await expect(preview(first).locator('img')).toHaveAttribute('src',restored(first));
 await expect(preview(last).locator('img')).toHaveAttribute('src',restored(last));
 await expect(preview(next).locator('img')).toHaveAttribute('src',next.image);
 await preview(last).click();
 await expect(page.locator('#deck-card-image')).toHaveAttribute('src',restored(last));
 await expect(page.locator('#card-preview')).toBeHidden();
 await page.getByRole('button',{name:'Close card',exact:true}).click();
 await expect(preview(last)).toBeFocused();
 expect(state.posts).toBe(0);
 await page.route('**/api/decks?share=history',route=>route.fulfill({json:{deck}}));
 await page.goto('/decks/shared.html?id=history');
 await expect(page.getByAltText(goku.name,{exact:true})).toHaveAttribute('src',restored(goku));
 await expect(page.getByAltText(first.name,{exact:true})).toHaveAttribute('src',restored(first));
 await expect(page.getByAltText(last.name,{exact:true})).toHaveAttribute('src',restored(last));
 await expect(page.getByAltText(next.name,{exact:true})).toHaveJSProperty('src',new URL(next.image,page.url()).href);
});

test('advancement stays in Arena and editing a deck preserves the saved choice',async({page})=>{
 const {practiceDeck}=await import('../public/practice-deck.js');
 const data=sample(), first=data.decks[0];
 const cards=practiceDeck();
 Object.assign(first,cards,{name:'Goku Test',advancement:'discard',personalities:[...cards.personalities,null].map(c=>c?snapshot(byId.get(c.id)):null)});
 await page.route('**/assets/cards/**',route=>route.fulfill({status:204}));
 const state=await account(page,data);
 await page.goto('/decks/?deck='+first.id);
 await expect(page.locator('.starting-details #tokui')).toBeVisible();
 await expect(page.getByLabel('Advance with')).toHaveCount(0);
 await page.locator('#deck-name').fill('Updated Goku');
 await page.locator('#library-tab').click();
 await expect.poll(()=>state.data.decks[0].name).toBe('Updated Goku');
 expect(state.data.decks[0].advancement).toBe('discard');
 expect(state.data.decks[1].advancement).toBe('anger');
 await page.goto('/arena/');
 await page.locator('#lobby-deck').selectOption(first.id);
 await page.locator('#open-practice').click();
 await page.locator('#practice').click();
 await expect(page.locator('#setup-bar button')).toHaveText('Start');
 const players=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('score-arena-session-v1')).game.players);
 expect(players.map(player=>player.advancement)).toEqual(['discard','anger']);
 await expect(page.locator('#advancement-choice')).toHaveValue('discard');
 await page.locator('#advancement-choice').selectOption('anger');
 await expect(page.locator('#advancement-choice')).toHaveValue('anger');
 expect(state.data.decks[0].advancement).toBe('discard');
});

test('the My Decks tab returns to the current folder without losing a pending Tokui-Waza edit',async({page})=>{
 await page.setViewportSize({width:800,height:1100});
 const deck=createDeck('expanded');
 deck.folderId='league';
 const state=await account(page,{active:deck.id,decks:[deck],folders:[{id:'league',name:'League'}]});
 await page.goto('/decks/?view=builder&deck='+deck.id);
 await expect(page.locator('#save-status')).toBeVisible();
 await expect(page.locator('#save-status')).toHaveText('Saved');
 await expect(page.locator('#back-to-decks')).toHaveCount(0);
 const library=page.getByRole('navigation',{name:'Deck workspace'}).getByRole('link',{name:'My Decks',exact:true});
 await library.click();
 await expect(page).toHaveURL(/view=library&folder=league$/);
 await expect(page.locator('#gallery-title')).toBeFocused();
 await expect(library).toHaveAttribute('aria-current','page');
 expect(state.posts).toBe(0);
 await page.locator('.deck-tile-open').click();
 await page.locator('#tokui').selectOption('Orange');
 await library.click();
 await expect(page.locator('#gallery-title')).toHaveText('League');
 await expect.poll(()=>state.data.decks[0].tokui).toBe('Orange');
 expect(state.posts).toBe(1);
 await page.reload();
 await page.locator('.deck-tile-open').click();
 await expect(page.locator('#tokui')).toHaveValue('Orange');
});

test('forum deck puts the format beside the count and preserves the share link',async({page})=>{
 await account(page);
 await page.goto('/decks/?view=library');
 const meta=await page.evaluate(async()=>{
  const {forumDeck}=await import('/decks/presentation.js');
  const post=forumDeck({title:'Broly',style:'Saiyan',card_count:85,format:'Focused Z',
   share_id:'example',personalities:[],cards:[],senseiDeck:[]});
  return [post.querySelector('.pd-title small').textContent,post.querySelector('.pd-intro a').getAttribute('href')];
 });
 expect(meta).toEqual(['Saiyan · 85 cards · Focused Z','/decks/shared.html?id=example']);
});

for(const width of [360,1280])test(`listed deck keeps its compact QR below the cards and expanded gallery at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:844});
 const deck=sample().decks[0];
 deck.visibility='public';
 deck.discussion={title:deck.name,author:'Test',created_at:'2026-12-24T00:00:00Z',comments:0,
   topic_id:10,card_count:2,mastery:deck.mastery,masteryCard:{...deck.mastery,qty:1},
   personalities:[{...deck.personalities[0],qty:1}],cards:[],senseiDeck:[]};
 const state=await account(page);
 await page.route('**/api/decks?share=listed',route=>route.fulfill({json:{deck}}));
 await page.goto('/decks/shared.html?id=listed');
 await expect(page.locator('.pd-summary')).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Copy link'})).toHaveCount(0);
 await expect(page.locator('.pd-title small')).toHaveText('2 cards · Focused Z');
 await expect(page.locator('.pd-intro + .pd-list + .pd-total')).toHaveText('Total 2 cards');
 const qr=page.locator('.pd-total + .pd-grid + .pd-export:last-child img');
 await expect(qr).toBeVisible();
 // The shared title inset can put this image at a fractional x coordinate.
 // Read its width directly so Firefox's rounded endpoints don't add a fraction.
 expect(await qr.evaluate(img=>img.getBoundingClientRect().width)).toBeLessThanOrEqual(120);
 const preview=page.locator('.pd-qr-preview');
 await preview.click();
 const zoom=page.locator('.pd-qr-zoom');
 await expect(zoom).toBeVisible();
 expect((await zoom.locator('img').boundingBox()).width).toBeGreaterThan(240);
 await zoom.getByRole('button',{name:'Close QR code'}).click();
 await expect(preview).toBeFocused();
 await page.locator('.pd-grid summary').click();
 await expect(page.locator('.pd-grid .account-card').last()).toBeVisible();
 const gallery=await page.locator('.pd-grid').boundingBox();
 expect((await qr.boundingBox()).y).toBeGreaterThanOrEqual(gallery.y+gallery.height);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 expect(state.posts).toBe(0);
});

test('Add to My Decks waits for confirmation and preserves the existing library',async({page})=>{
 const deck=sample().decks[0];
 deck.visibility='unlisted';
 const avatar=portraitChoices(goku).find(c=>c.id==='goku-ssj3-z');
 deck.avatarId=avatar.id;
 const existing=createDeck();
 existing.name='Keep my private deck';
 const state=await account(page,{decks:[existing],active:existing.id});
 await page.route('**/api/decks?share=sample',route=>route.fulfill({json:{deck}}));
 await page.goto('/decks/shared.html?id=sample');
 await expect(page.locator('.pd-intro .pd-face img')).toHaveAttribute('src',avatar.url);
 await page.getByRole('link',{name:'Add to My Decks'}).click();
 const confirm=page.locator('#confirm-image-import');
 await expect(confirm).toBeVisible();
 await expect(confirm).toHaveText('Save to My Decks');
 await expect(page.locator('#deck-image-preview')).toContainText(deck.name);
 expect(state.posts).toBe(0);
 await confirm.click();
 await expect.poll(()=>state.data.decks.length).toBe(2);
 expect(state.posts).toBe(1);
 expect(state.data.decks[0]).toEqual(existing);
 const copy=state.data.decks[1];
 expect(copy.avatarId).toBe(avatar.id);
 expect(copy.id).not.toBe(deck.id);
 expect(copy.visibility).toBe('private');
 expect(copy.name).toBe(deck.name);
 expect(copy.personalities[0].id).toBe(goku.id);
 expect(copy.mastery.id).toBe(mastery.id);
});

test('a visitor can download a shared PNG and import it as a new private deck',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const deck=sample().decks[0];
 deck.visibility='public';
 const state=await account(page,{decks:[],active:null});
 await page.route('**/api/decks?share=sample',route=>route.fulfill({json:{deck}}));
 await page.goto('/decks/shared.html?id=sample');
 await expect(page.locator('.pd-grid[open] + .pd-total')).toHaveText('Total 2 cards');
 await expect(page.locator('.pd-total + .pd-export:last-child img')).toBeVisible();
 await expect(page.locator('.pd-export a[download]')).toBeVisible();
 const [download]=await Promise.all([page.waitForEvent('download'),page.locator('.pd-export a[download]').click()]);
 expect(download.suggestedFilename()).toMatch(/\.png$/);
 expect(state.posts).toBe(0);
 await page.getByRole('link',{name:'Import QR Code'}).click();
 const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.getByRole('button',{name:'Import QR Code',exact:true}).click()]);
 await chooser.setFiles({name:download.suggestedFilename(),mimeType:'image/png',buffer:await readFile(await download.path())});
 await page.locator('#confirm-image-import').click();
 await expect.poll(()=>state.data.decks.length).toBe(1);
 const copy=state.data.decks[0];
 expect(copy.visibility).toBe('private');
 expect(copy.id).not.toBe(deck.id);
 expect(copy.name).toBe(deck.name);
 expect(copy.personalities[0].id).toBe(goku.id);
 expect(copy.mastery.id).toBe(mastery.id);
});

test('a missing or cancelled shared copy never changes My Decks',async({page})=>{
 const state=await account(page);
 await page.route('**/api/decks?share=gone',route=>route.fulfill({status:404,json:{error:'This deck is private or no longer available.'}}));
 await page.goto('/decks/?view=library&copy=gone');
 await expect(page.locator('#deck-image-status')).toHaveText('This deck is private or no longer available.');
 await expect(page.locator('#confirm-image-import')).toBeHidden();
 await page.locator('#close-deck-image').click();
 await page.route('**/api/decks?share=live',route=>route.fulfill({json:{deck:sample().decks[0]}}));
 await page.goto('/decks/?view=library&copy=live');
 await expect(page.locator('#confirm-image-import')).toBeVisible();
 await page.keyboard.press('Escape');
 await page.reload();
 await expect(page.locator('.deck-tile')).toHaveCount(3);
 await expect(page.locator('#deck-image-dialog')).toBeHidden();
 expect(state.posts).toBe(0);
});

test('a private deck can export a QR image from its options without publishing',async({page})=>{
 const state=await account(page);
 await page.goto('/decks/?view=library');
 await page.getByRole('button',{name:'Options for Goku • Red Mastery'}).click();
 await page.getByRole('button',{name:'Download QR code'}).click();
 await expect(page.locator('#deck-image-preview canvas')).toBeVisible();
 await expect(page.locator('#download-deck-image')).toHaveAttribute('download',/\.png$/);
 expect(state.posts).toBe(0);
 expect(state.data.decks[0].visibility).toBe('private');
});

test('shared list and gallery keep the same tiltable card viewer without navigating or saving',async({page})=>{
 const deck=sample().decks[0],state=await account(page);
 deck.discussion={title:deck.name,author:'Player',created_at:'2026-12-24T00:00:00Z',comments:0,
   topic_id:10,card_count:1,personalities:[{name:goku.name,set:goku.set,number:goku.number,qty:1}],cards:[],senseiDeck:[]};
 await page.route('**/api/decks?share=cards',route=>route.fulfill({json:{deck}}));
 await page.setViewportSize({width:390,height:844});
 await page.goto('/decks/shared.html?id=cards');
 const row=page.locator('.pd-list a').first();
 await expect(row).toHaveAttribute('href','/cards/saiyan-saga/158');
 await row.click();
 const viewer=page.locator('#deck-card-lightbox'),close=viewer.locator('button');
 await expect(viewer).toBeVisible();
 await expect(viewer).toHaveCSS('border-top-width','0px');
 await expect(viewer.locator('button')).toHaveCount(1);
 await expect(close).toHaveAccessibleName('Close card');
 await expect(close).toHaveCSS('width','50px');
 await expect(viewer.locator('img')).toHaveAttribute('src',goku.image);
 await expect.poll(()=>viewer.locator('img').evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
 // A shared deck should remain visible around the card, including on tablets
 // and in landscape, without shrinking the close target or cropping the art.
 for(const [width,height] of [[390,844],[800,1147],[1280,900],[844,390]]){
  await page.setViewportSize({width,height});
  const card=await viewer.locator('img').boundingBox(),button=await close.boundingBox();
  expect(card.width).toBeGreaterThan(150);
  expect(card.width).toBeLessThanOrEqual(Math.min(450,width*.8)+1);
  expect(card.height).toBeLessThanOrEqual(height*.65);
  expect(card.width/card.height).toBeCloseTo(5/7,2);
  expect(button.width).toBeCloseTo(50,2);
  expect(button.height).toBeCloseTo(50,2);
  expect(button.y).toBeGreaterThan(0);
  expect(button.y+button.height).toBeLessThanOrEqual(card.y);
  expect(card.y+card.height).toBeLessThan(height);
 }
 // At full left tilt the top-right corner can extend over the close control.
 await page.setViewportSize({width:800,height:1147});
 // Finish the resize reset before sending the next keyboard gesture.
 await page.evaluate(()=>new Promise(requestAnimationFrame));
 const stage=viewer.locator('.card-motion-stage');
 for(let i=0;i<5;i++)await stage.press('ArrowLeft');
 await expect(viewer.locator('.card-object')).toHaveAttribute('style',/rotateY\(-30deg\)/);
 expect(await close.evaluate(button=>{
  const {x,y,width,height}=button.getBoundingClientRect();
  const image=button.closest('dialog').querySelector('img');
  // The face ignores clicks by default, even when it visually hides the X.
  image.style.pointerEvents='auto';
  const top=document.elementFromPoint(x+width/2,y+height/2);
  image.style.removeProperty('pointer-events');
  return top===button;
 })).toBe(true);
 await page.setViewportSize({width:390,height:844});
 await page.evaluate(()=>new Promise(requestAnimationFrame));
 await stage.press('ArrowRight');
 await expect(viewer.locator('.card-object')).toHaveAttribute('style',/rotateY/);
 await close.click();
 await expect(row).toBeFocused();
 await page.locator('.pd-grid summary').click();
 await page.locator('.shared-card-grid a').first().click();
 await expect(viewer).toBeVisible();
 await expect(viewer.locator('img')).toHaveAttribute('src',goku.image);
 await page.keyboard.press('Escape');
 await expect(viewer).toBeHidden();
 await expect(page).toHaveURL(/shared.html\?id=cards$/);
 expect(state.posts).toBe(0);
});

test('GT Backer belongs with the MP in the builder, shared list and gallery',async({page})=>{
 const deck=createDeck(),hi=snapshot(byId.get('shadow-dragon-273-goku-child-warrior')),backer=snapshot(byId.get('shadow-dragon-036-gokus-return'));
 deck.personalities[1]=hi;
 deck.cards=[{...backer,qty:2}];
 const state=await account(page,{active:deck.id,decks:[deck]});
 const art=route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="1060" height="1484"/>'});
 await page.route('**/assets/cards/**',art);
 await page.route('**/api/cards/gt-composite?*',art);
 await page.goto('/decks/?view=builder&deck='+deck.id);
 await page.locator('#gt-backer').selectOption(backer.id);
 const selected=page.locator('#personalities .mp-backer');
 await expect(page.locator('#starting-extras')).not.toContainText(backer.name);
 await expect(selected).toContainText(backer.name);
 await expect(page.locator('#deck-total')).toHaveText('3 cards');
 await expect(page.locator('#starting-count')).toHaveText('1');
 const composite=new RegExp('hiTech='+hi.id+'&backer='+backer.id);
 await expect(page.locator('#personalities img').first()).toHaveAttribute('src',composite);
 await page.locator('#personalities .deck-row .row-name').first().click();
 await expect(page.locator('#deck-card-image')).toHaveAttribute('src',composite);
 await page.keyboard.press('Escape');
 await expect.poll(()=>state.data.decks[0].backer?.id).toBe(backer.id);
 // The same Backer and two separate Life Deck copies must survive a PNG round trip.
 const pngCode=await page.evaluate(async saved=>{
  const {drawDeckImage}=await import('/decks/deck-image.js');
  const {default:jsQR}=await import('/decks/vendor/jsQR.js');
  const canvas=await drawDeckImage(saved),{width,height}=canvas;
  return jsQR(canvas.getContext('2d').getImageData(0,0,width,height).data,width,height)?.data;
 },state.data.decks[0]);
 const copy=await decodeDeck(pngCode,catalog);
 expect(copy.backer?.id).toBe(backer.id);
 expect(copy.cards.map(c=>[c.id,c.qty])).toEqual([[backer.id,2]]);
 await selected.getByRole('button',{name:'Clear GT Backer'}).click();
 await expect(selected).toHaveCount(0);
 await expect(page.locator('#deck-total')).toHaveText('3 cards');
 await expect(page.locator('#life-list .copies')).toHaveText('2');
 await expect(page.locator('#personalities img')).toHaveAttribute('src',hi.image);

 deck.backer=backer;
 deck.discussion={title:deck.name,author:'Player',created_at:'2026-12-24T00:00:00Z',comments:0,
   topic_id:10,card_count:3,personalities:[{name:hi.name,set:hi.set,number:hi.number,level:hi.level,qty:1}],
   backer:{name:backer.name,set:backer.set,number:backer.number,qty:1},cards:deck.cards,senseiDeck:[]};
 await page.route('**/api/decks?share=gt',route=>route.fulfill({json:{deck}}));
 await page.goto('/decks/shared.html?id=gt');
 await expect(page.locator('.pd-group').filter({hasText:'Main Personality'}).locator('.pd-backer')).toContainText('Excluded from total');
 await expect(page.locator('.pd-backer')).toContainText('Shadow Dragon Saga #36');
 await expect(page.locator('.pd-total')).toHaveText('Total 3 cards');
 await page.locator('.pd-backer a').click();
 await expect(page.locator('#deck-card-image')).toHaveAttribute('src',backer.image);
 await page.keyboard.press('Escape');
 await page.locator('.pd-list a').first().click();
 await expect(page.locator('#deck-card-image')).toHaveAttribute('src',composite);
 await page.keyboard.press('Escape');
 await page.locator('.pd-grid summary').click();
 await expect(page.locator('.pd-grid h2').first()).toHaveText('Main Personality · 1');
 await expect(page.locator('.shared-card-grid img').first()).toHaveAttribute('src',composite);
 await expect(page.locator('.shared-card-grid').first()).toContainText('GT Backer · '+backer.name);
 deck.discussion=null;
 await page.reload();
 await expect(page.locator('.shared-card-grid').first()).toContainText('GT Backer · '+backer.name);
 deck.backer=null;
 await page.reload();
 await expect(page.locator('.pd-grid')).toContainText('No Backer selected');
});

for(const viewport of [{width:800,height:1150},{width:390,height:844}])
test('Sensei preview action adds directly to a separate pile at '+viewport.width+'px',async({page})=>{
 const deck=createDeck(),card=byId.get('shadow-dragon-240-maniacal-blinding-slash');
 deck.sensei=snapshot(byId.get('world-games-140-north-kai-sensei'));
 deck.cards=[{...snapshot(byId.get('saiyan-001-orange-standing-fist-punch')),qty:84}];
 const state=await account(page,{active:deck.id,decks:[deck]});
 await page.route('**/assets/cards/**',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="1060" height="1484"/>'}));
 await page.setViewportSize(viewport);
 await page.goto('/decks/?view=builder&deck='+deck.id);
 await expect(page.locator('#deck-total')).toHaveText('85 cards');
 if(await page.locator('#cards-tab').isVisible())await page.locator('#cards-tab').click();
 await page.locator('#query').fill(card.name);
 const art=page.getByRole('button',{name:/^Preview Maniacal Blinding Slash,/});
 await art.click();
 const primary=page.locator('#preview-add'),sensei=page.getByRole('button',{name:'Add to Sensei Deck',exact:true});
 await expect(primary).toBeInViewport({ratio:1});
 await expect(sensei).toBeInViewport({ratio:1});
 await expect(sensei).toBeEnabled();
 await expect(page.locator('#card-preview')).toHaveJSProperty('open',true);
 expect(await page.locator('#card-preview').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 await sensei.click();
 await expect(page.locator('#preview-status')).toHaveText('Added '+card.name+' to Sensei Deck');
 await expect(sensei).toBeDisabled();
 await expect(primary).toBeDisabled();
 await expect.poll(()=>state.data.decks[0].senseiDeck[0]?.id).toBe(card.id);
 expect(state.data.decks[0].cards).toEqual(deck.cards);
 await page.locator('#close-preview').click();
 await expect(page.locator('#destination')).toHaveValue('auto');
 await expect(page.locator('#sensei-count')).toHaveText('1');
 await expect(page.locator('#deck-total')).toHaveText('85 cards');
 await page.locator('#destination').selectOption('senseiDeck');
 await art.click();
 await expect(primary).toBeHidden();
 await expect(sensei).toBeDisabled();
 await expect(page.locator('#preview-status')).toContainText('limited to one per deck');
});

test('GT Backer moves one existing Sensei card to the MP, persists, and can repair a duplicate',async({page})=>{
 const deck=createDeck(),get=id=>snapshot(byId.get(id));
 const backer=get('baby-046-goku-s-chin-break');
 deck.personalities[1]=get('shadow-dragon-273-goku-child-warrior');
 deck.sensei=get('world-games-140-north-kai-sensei');
 deck.senseiDeck=[{...backer,qty:1},{...get('android-092-city-in-turmoil'),qty:13}];
 const state=await account(page,{active:deck.id,decks:[deck]});
 await page.route('**/assets/cards/**',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="1060" height="1484"/>'}));
 await page.setViewportSize({width:390,height:844});
 await page.goto('/decks/?view=builder&deck='+deck.id);
 await expect(page.locator('#checks')).toContainText('13 Sensei Deck cards');
 await expect(page.locator('#gt-backer option[value="'+backer.id+'"]')).toContainText('from Sensei Deck');
 await page.locator('#gt-backer').selectOption(backer.id);
 await expect(page.locator('#personalities .mp-backer')).toContainText(backer.name);
 await expect(page.locator('#sensei-list')).not.toContainText(backer.name);
 await expect(page.locator('#sensei-count')).toHaveText('13');
 await expect(page.locator('#checks')).not.toContainText('13 Sensei Deck cards');
 await expect(page.locator('#deck-total')).toHaveText('2 cards');
 await expect.poll(()=>state.data.decks[0].backer?.id).toBe(backer.id);
 expect(state.data.decks[0].senseiDeck).toHaveLength(1);
 // A legacy save may have both the selection and an extra playable copy.
 state.data.decks[0].senseiDeck.push({...backer});
 await page.reload();
 await expect(page.locator('#sensei-count')).toHaveText('14');
 await page.getByRole('button',{name:'Remove one extra copy from Sensei Deck'}).click();
 await expect(page.locator('#sensei-count')).toHaveText('13');
 await expect(page.locator('#personalities .mp-backer')).toContainText(backer.name);
 await expect.poll(()=>state.data.decks[0].senseiDeck.length).toBe(1);
 expect(state.data.decks[0].visibility).toBe('private');
});

for(const id of ['android-007-blasted-land','android-008-gravity-chamber','movie7-m24-trunks-swordplay-drill'])
test(`shared and builder thumbnails preserve portrait slots and previews stay readable: ${id}`,async({page})=>{
 const card=byId.get(id);
 const state=await account(page),deck=state.data.decks[0];
 deck.cards=[{...snapshot(card),qty:1}];
 await page.route('**/api/decks?share=wide',route=>route.fulfill({json:{deck}}));
 const view=await readFile(new URL('../public/cards/card-view.js',import.meta.url),'utf8');
 await page.route('**/cards/card-view.js*',route=>route.fulfill({contentType:'application/javascript',
  body:view.replace('const extraRestorations=new Set([]);','const extraRestorations=new Set(["'+card.id+'"]);')}));
 await page.route(new RegExp('/assets/cards/(?:restored/)?'+id+'\\.webp'),route=>{
  const classic=route.request().url().includes('/restored/');
  return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="'+(classic?1060:card.width)+'" height="'+(classic?1484:card.height)+'"/>'});
 });
 const setEdition=edition=>page.evaluate(value=>{
  document.documentElement.dataset.cardView=value;
  window.dispatchEvent(new Event('dragon:card-view-change'));
 },edition);
 const check=async(img,classic,thumbnail=false)=>{
  await expect(img).toHaveJSProperty('naturalWidth',classic?1060:card.width);
  const sideways=thumbnail&&(card.type==='Battleground'||card.type==='Location');
  const wide=!sideways&&(classic||card.width>card.height);
  await expect.poll(()=>img.evaluate(el=>{
   const b=el.getBoundingClientRect();
   return b.width/b.height;
  })).toBeCloseTo(wide?1.4:5/7,2);
  const rotation=sideways?(classic?0:-1):(classic?1:0);
  expect(await img.evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).b)).toBeCloseTo(rotation);
 };
 await page.setViewportSize({width:800,height:1280});
 await page.goto('/decks/shared.html?id=wide');
 const gallery=page.locator('.shared-card-grid img[alt="'+card.name+'"]');
 await expect(gallery).toBeVisible();
 await check(gallery,false,true);
 await setEdition('classic');await check(gallery,true,true);
 await gallery.locator('..').click();
 const image=page.locator('#deck-card-image');
 await check(image,true);
 await setEdition('v3');await check(image,false);
 await page.keyboard.press('Escape');
 await page.goto('/decks/?view=builder&deck='+deck.id);
 await page.getByRole('button',{name:'Card grid',exact:true}).click();
 const row=page.locator('#life-list .row-thumbnail');
 await check(row,false,true);
 await setEdition('classic');await check(row,true,true);
 await setEdition('v3');await check(row,false,true);
 await page.locator('#cards-tab').click();
 await page.locator('#query').fill(card.name);
 const tile=page.locator('.card-art img[alt="'+card.name+'"]');
 await check(tile,false,true);await setEdition('classic');await check(tile,true,true);
 await tile.click();
 await check(page.locator('#preview-image'),true);
 await expect(page.locator('#preview-name')).toHaveText(card.name);
 await expect(page.locator('#close-preview')).toBeInViewport();
 await setEdition('v3');await check(page.locator('#preview-image'),false);
 await expect(page.locator('#card-preview')).toHaveAttribute('data-layout',card.width>card.height?'landscape':'portrait');
});

async function expectAnchoredMenu(menu) {
 const summary=menu.locator('summary'),panel=menu.locator('.action-popover');
 await expect(panel).toBeVisible();
 await expect(summary.locator('svg').first()).toHaveCSS('color','rgb(255, 255, 255)');
 const metrics=await menu.evaluate(el=>{
  const popover=el.querySelector('.action-popover');
  const box=popover.getBoundingClientRect(),trigger=el.querySelector('summary').getBoundingClientRect();
  const style=getComputedStyle(popover);
  return {gap:box.top-trigger.bottom,aligned:box.left<=trigger.left+1&&box.right>=trigger.right-1,
    visible:box.left>=0&&box.right<=innerWidth,uniform:style.borderTop===style.borderBottom};
 });
 expect(metrics.gap).toBeGreaterThanOrEqual(0);
 expect(metrics.gap).toBeLessThanOrEqual(5);
 expect(metrics).toMatchObject({aligned:true,visible:true,uniform:true});
}

for(const width of [360,1280])test('deck tools show quantities, odds and independent print copies at '+width,async({page})=>{
 await page.setViewportSize({width,height:820});
 const deck=sample().decks[0];
 const focusedZ=width===360;
 deck.format=focusedZ?'z':'expanded';
 const punch=snapshot(byId.get('saiyan-006-red-lunge-punch'));
 deck.cards=[{...punch,qty:3},{...snapshot(byId.get('saiyan-007-red-reverse-punch')),qty:3},snapshot(byId.get('frieza-004-red-energy-suspension'))];
 deck.senseiDeck=[punch];
 const state=await account(page,{active:deck.id,decks:[deck]});
 await page.route('**/api/decks?share=example',route=>route.fulfill({json:{deck}}));
 await page.route('**/assets/cards/**',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="50" height="70"><rect width="50" height="70" fill="#c81232"/></svg>'}));
 await page.goto('/decks/?view=builder');
 const tools=page.locator('#tools-menu'),trigger=tools.locator('summary'),dialog=page.locator('#deck-tool-dialog');
 const share=page.locator('#share-menu');
 for (const selector of ['#share-menu summary','#native-share','#tile-share']) {
  await expect(page.locator(selector+' svg g[fill="currentColor"] circle[r="4"]')).toHaveCount(3);
 }
 if(width===360)await page.setViewportSize({width:568,height:320});
 await share.locator('summary').click();
 await expectAnchoredMenu(share);
 if(width===360){
  await expect.poll(()=>share.evaluate(el=>{
   const bottom=el.querySelector('.action-popover').getBoundingClientRect().bottom;
   return el.querySelector('summary').getBoundingClientRect().top>=0&&bottom<=document.querySelector('.mobile-tabs').getBoundingClientRect().top;
  })).toBe(true);
  await page.setViewportSize({width,height:820});
 }
 await trigger.click();
 await expectAnchoredMenu(tools);
 await expect(trigger.locator('svg').first()).toBeVisible();
 await expect(tools.locator('button')).toHaveText(['Statistics','Deck Image','Proxy Printer','Import deck QR image','Duplicate deck']);
 await tools.getByText('Statistics').click();
 await expect(dialog.locator('.deck-stat-group h4 strong')).toHaveText(['2','7','1']);
 await expect(dialog.locator('.deck-stat-title')).toContainText('9 cards');
 async function checkOdds(){
  await expect(dialog.locator('.deck-odds thead th')).toHaveText(focusedZ?['Life Deck','Qty','Draw 3']:['Life Deck','Qty','Draw 3','Top 6']);
  await expect(dialog.locator('.deck-odds tbody tr').filter({hasText:'Red Energy Suspension'}).locator('td')).toHaveText(focusedZ?['1','42.86%']:['1','42.86%','85.71%']);
  if(focusedZ){
   await expect(dialog).toContainText('Focused Z draws the top three');
   await expect(dialog).not.toContainText(/Expanded|top six|reorder/i);
  }
 }
 await checkOdds();
 expect(await dialog.locator('.deck-tool-body').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 await page.keyboard.press('Escape');
 await expect(trigger).toBeFocused();
 await trigger.click();
 await tools.getByText('Deck Image').click();
 await expect(dialog.locator('.deck-poster-preview img')).toHaveAttribute('alt',/3 × Red Lunge Punch.*1 × Red Lunge Punch/);
 await expect(dialog.locator('.deck-poster-download')).toBeVisible({timeout:15000});
 const imgFile=page.waitForEvent('download');
 await dialog.getByText('Download PNG').click();
 const png=await readFile(await (await imgFile).path());
 expect(png.subarray(1,4).toString()).toBe('PNG');
 await dialog.locator('.site-close').click();
 await trigger.click();
 await tools.getByText('Proxy Printer').click();
 await expect(dialog.locator('.proxy-count')).toHaveText('10 cards · 2 sheets');
 await expect(dialog.locator('.proxy-preview img')).toHaveCount(9);
 await dialog.locator('.proxy-editor > summary').click();
 await dialog.locator('.proxy-list input').last().fill('0');
 await expect(dialog.locator('.proxy-count')).toHaveText('9 cards · 1 sheet');
 await dialog.locator('#proxy-paper').selectOption('a4');
 await dialog.locator('#proxy-ink').check();
 const pdfFile=page.waitForEvent('download');
 await dialog.locator('#proxy-download').click();
 const pdf=(await readFile(await (await pdfFile).path())).toString('latin1');
 expect(pdf).toMatch(/^%PDF-/);
 expect(pdf.match(/\/C\d+ Do/g)).toHaveLength(9);
 expect(state.posts).toBe(0);
 await page.goto('/decks/shared.html?id=example');
 await trigger.click();
 await expectAnchoredMenu(tools);
 await expect(tools.locator('button')).toHaveText(['Statistics','Deck Image','Proxy Printer']);
 await tools.getByText('Statistics').click();
 await expect(dialog.locator('.deck-stat-title')).toContainText('9 cards');
 await checkOdds();
});

test('My Decks folders keep decks and their format when moved, renamed and removed',async({page},testInfo)=>{
 await page.setViewportSize({width:390,height:844});
 const state=await account(page);
 const click=selector=>page.locator(selector).click();
 const submit=()=>click('#library-submit');
 await page.goto('/decks/?view=library');
 await click('#new-menu summary');
 await expectAnchoredMenu(page.locator('#new-menu'));
 await click('#new-folder');
 await page.locator('#library-fields input').fill('Archived');
 await submit();
 await expect(page.locator('#deck-folders')).toContainText('Archived');
 await page.getByRole('button',{name:'Options for Goku • Red Mastery'}).click();
 await click('#tile-move');
 await expect(page.locator('#library-fields option')).toHaveText('Archived');
 await submit();
 await expect(page.locator('.deck-tile')).toHaveCount(2);
 await expect(page.locator('#deck-folders')).toContainText('1 deck');
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:testInfo.outputPath('folders.png'),fullPage:true});
 await click('#deck-folders a');
 await expect(page.locator('#deck-tiles')).toContainText('Goku • Red Mastery');
 await click('#new-menu summary');await click('#new-deck');
 await expect(page.locator('#library-fields input:checked')).toHaveCount(0);
 await submit();
 await expect(page.locator('#library-dialog')).toBeVisible();
 await page.screenshot({path:testInfo.outputPath('formats.png')});
 await page.locator('#library-fields [value=z]').check();
 await submit();
 await expect(page.locator('#builder-format')).toHaveText('Focused Z');
 await page.locator('#deck-name').fill('Focused test');
 await click('#save-deck');await expect(page.locator('#save-status')).toHaveText('Saved');
 expect(state.data.decks.find(d=>d.name==='Focused test')).toMatchObject({folderId:state.data.folders[0].id,format:'z'});
 await click('#cards-tab');
 const sets=await page.locator('#set option').allTextContents();
 expect(sets).toContain('Saiyan Saga');
 expect(sets).not.toContain('Shadow Dragon Saga');
 expect(sets).not.toContain('Tuff Enuff');
 await click('#library-tab');
 await expect(page.locator('#gallery-title')).toHaveText('Archived');
 await page.reload();
 await expect(page.locator('.deck-tile')).toHaveCount(2);
 await click('#all-decks');
 await click('.library-folder button');await click('[data-rename]');
 await page.locator('#library-fields input').fill('Tournament');await submit();
 await expect(page.locator('.library-folder')).toContainText('Tournament');
 await click('.library-folder button');await submit();
 await expect(page.locator('#library-fields')).toContainText('move to My Decks');
 await submit();
 await expect(page.locator('.deck-tile')).toHaveCount(4);
 await expect.poll(()=>state.data.folders?.length).toBe(0);
 expect(state.data.decks.some(d=>d.folderId)).toBe(false);
 await page.reload();
 await expect(page.locator('#deck-tiles')).toContainText('Focused Z');
});

test('format chooser filters searches on direct creation and cancels without adding decks',async({page})=>{
 await page.setViewportSize({width:1280,height:880});
 const state=await account(page,{active:null,decks:[]});
 await page.goto('/decks/?view=builder');
 await page.locator('#library-cancel').click();
 await expect(page.locator('#empty-library')).toBeVisible();
 expect(state.posts).toBe(0);
 for(const format of ['gt','expanded']){
  await page.goto('/decks/?view=builder&new=1');
  await page.locator('#library-fields [value='+format+']').check();
  await page.locator('#library-submit').click();
  await expect(page.locator('#builder-format')).toHaveText(format==='gt'?'Focused GT':'Expanded');
  const sets=await page.locator('#set option').allTextContents();
  expect(sets.includes('Saiyan Saga')).toBe(format==='expanded');
  expect(sets).toContain('Shadow Dragon Saga');
  expect(sets.includes('Tuff Enuff')).toBe(format==='expanded');
  await expect.poll(()=>state.data.decks.at(-1)?.format).toBe(format);
  for(const [name,id] of [['Black Smackdown','tuff-enuff-tf1-black-smackdown'],['Flashy Move','cell-games-redemptions-02-flashy-move'],['Energy Explosion','league-l1-5-energy-explosion']]){
   await page.locator('#query').fill(name);
   const add=page.locator('.add-card[data-id="'+id+'"]');
   await expect(add).toHaveCount(format==='expanded'?1:0);
   if(format==='expanded')await add.click();
  }
  await page.locator('#query').fill('Broken Drill');
  const drill=page.locator('.add-card[data-id="gt-league-l4-8-giru-s-broken-drill"]');
  await expect(drill).toBeVisible();
  if(format==='expanded'){
   await drill.click();
   await page.locator('#save-deck').click();
   await expect.poll(()=>state.data.decks.at(-1)?.cards.map(card=>card.id)).toEqual([
    'tuff-enuff-tf1-black-smackdown','cell-games-redemptions-02-flashy-move',
    'league-l1-5-energy-explosion','gt-league-l4-8-giru-s-broken-drill'
   ]);
  }
 }
});

test('Deck Image previews before downloads finish and only reuses complete, unchanged exports', async({page})=>{
 const deck=sample().decks[0];
 const punch=snapshot(byId.get('saiyan-006-red-lunge-punch'));
 deck.cards=[{...punch,qty:3}];
 deck.senseiDeck=[punch];
 await account(page,{active:deck.id,decks:[deck]});
 await page.route('**/api/decks?share=example',route=>route.fulfill({json:{deck}}));
 const gate=Promise.withResolvers();
 const requests=[];
 await page.route('**/assets/cards/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  requests.push(path);
  if(path.includes('red-lunge-punch'))await gate.promise;
  await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="50" height="70"><rect width="50" height="70" fill="#ca1033"/></svg>'});
 });
 await page.goto('/decks/shared.html?id=example',{waitUntil:'domcontentloaded'});
 const dialog=page.locator('#deck-tool-dialog'),preview=dialog.locator('.deck-poster-preview');
 const link=dialog.locator('.deck-poster-download');
 const open=async()=>{
  await page.locator('#tools-menu summary').click();
  await page.locator('button[data-tool=poster]').click();
 };
 const close=async()=>{
  await dialog.locator('.site-close').click();
  await expect(dialog).toHaveCount(0);
 };
 try{
  await open();
  await expect(preview.locator('canvas')).toBeVisible();
  await expect(preview.locator('canvas')).toHaveAccessibleName(/3 × Red Lunge Punch.*1 × Red Lunge Punch/);
  await expect.poll(()=>dialog.locator('progress').evaluate(el=>el.value)).toBe(2);
  await expect(link).toBeHidden();
  await dialog.getByText('Zoom in').click();
  await expect(preview).toHaveClass(/zoomed/);
 }finally{gate.resolve();}
 await expect(link).toBeVisible();
 await expect(preview.locator('img')).toBeVisible();
 await expect(preview).toHaveClass(/zoomed/);
 expect(requests.filter(p=>p.includes('red-lunge-punch'))).toHaveLength(1);
 const firstRequests=requests.length;
 await close();
 // A second open must be independent of the network and the PNG encoder.
 await page.evaluate(()=>{
  const original=HTMLCanvasElement.prototype.toBlob;
  window.encodes=0;
  HTMLCanvasElement.prototype.toBlob=function(...args){window.encodes++;return original.apply(this,args);};
 });
 await open();
 await expect(link).toBeVisible();
 expect(await page.evaluate(()=>window.encodes)).toBe(0);
 expect(requests).toHaveLength(firstRequests);
 await close();
 await page.evaluate(()=>{document.documentElement.dataset.cardView='classic';});
 await open();
 await expect(link).toBeVisible();
 expect(await page.evaluate(()=>window.encodes)).toBe(1);
 expect(requests.some(p=>p.includes('/restored/')&&p.includes('red-lunge-punch'))).toBe(true);
});

for(const width of [320,390,800,960,1440])test(`public deck lists, tiles, search and sort at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:900});
 const rows=Array.from({length:10},(_,i)=>({
  title:'Public deck '+i,author:'Kai',style:'Saiyan',card_count:80,format:'Expanded',comments:i,
  share_id:'deck-'+i,topic_id:i+1,created_at:'2026-12-23',
  portrait:'/arena/portraits/goku.webp',hdPortrait:'/arena/portraits/hd/goku.webp',character:'goku',colors:['#30b477','#11633b']
 }));
 await page.route('**/api/auth/session',route=>route.fulfill({json:{user:null}}));
 await page.route('**/api/decks?list=1*',route=>{
  const query=new URL(route.request().url()).searchParams;
  const decks=rows.filter(row=>row.title.includes(query.get('q')||''));
  if(query.get('order')==='reverse')decks.reverse();
  return route.fulfill({json:{decks,page:1,hasMore:false}});
 });
 await page.goto('/decks/');
 const list=page.locator('article.pd-row'),tiles=page.locator('.directory-tile');
 const views=page.getByRole('group',{name:'Public deck display'});
 const listView=views.getByRole('button',{name:'List view'}),gridView=views.getByRole('button',{name:'Grid view'});
 const layout=()=>new URL(page.url()).searchParams.get('layout');
 await expect(listView).toHaveAttribute('aria-pressed','true');
 await expect(list).toHaveCount(8);
 expect(layout()).toBeNull();
 await expect(list.first().locator('.pd-by')).toContainText('Kai');
 await expect(list.first().locator('.pd-comments')).toHaveAttribute('href','/forums/topic/1');
 await expect(list.first().locator('.pd-art img')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 const toolbar=page.locator('.directory-toolbar'),bounds=await toolbar.boundingBox();
 await expect(page.locator('.directory-new')).toHaveCSS('height',width<=600?'38px':'44px');
 await expect(page.locator('.directory-search')).toHaveCSS('height',width<=700?'46px':'50px');
 for(const selector of ['#directory-sort','#directory-order','#directory-toggle']){
  await expect(page.locator(selector)).toHaveCSS('height','44px');
 }
 await gridView.click();
 await expect(gridView).toHaveAttribute('aria-pressed','true');
 expect(layout()).toBe('grid');
 await expect(tiles).toHaveCount(8);
 expect(await toolbar.boundingBox()).toEqual(bounds);
 await expect(tiles.first().locator('.pd-art img')).toHaveAttribute('srcset',/goku.webp 512w/);
 await expect(page.locator('#directory-filters')).toBeHidden();
 await expect(page.locator('.directory-new')).toHaveCSS('text-transform','none');
 await page.evaluate(()=>document.fonts.ready);
 expect(await page.evaluate(()=>document.fonts.check('700 15px "JetBrains Sans"'))).toBe(true);
 const columns=await page.locator('.pd-results').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length);
 expect(columns).toBe(width<=680?2:width<=820?3:4);
 await page.getByRole('button',{name:/load more \(2\)/i}).click();
 await expect(tiles).toHaveCount(10);
 await listView.click();
 await expect(list).toHaveCount(10);
 await expect(list.last().locator('.pd-open')).toHaveText('Public deck 9');
 await gridView.click();
 await expect(tiles).toHaveCount(10);
 await page.locator('#directory-order').click();
 await expect(page.locator('.pd-open').first()).toHaveText('Public deck 9');
 await expect(page.locator('#directory-order')).toHaveAttribute('aria-pressed','true');
 await page.keyboard.press('/');
 const field=page.getByRole('searchbox',{name:'Search decks or players'});
 await expect(field).toBeFocused();
 await field.fill('deck 4');
 await expect(tiles).toHaveCount(1);
 await expect(tiles.locator('.pd-open')).toHaveText('Public deck 4');
 await page.locator('#directory-toggle').click();
 await page.getByRole('combobox',{name:'Filter by style'}).selectOption('Saiyan');
 await page.getByRole('combobox',{name:'Filter by format'}).selectOption('expanded');
 await expect(page.locator('#directory-toggle span')).toHaveText('2');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.locator('#directory-filters button').click();
 await expect(page.locator('#directory-toggle span')).toBeHidden();
 await expect(field).toHaveValue('deck 4');
 expect(layout()).toBe('grid');
 await page.reload();
 await expect(gridView).toHaveAttribute('aria-pressed','true');
 await expect(tiles.locator('.pd-open')).toHaveText('Public deck 4');
 await listView.click();
 expect(layout()).toBeNull();
 await page.reload();
 await expect(listView).toHaveAttribute('aria-pressed','true');
 await expect(list.locator('.pd-open')).toHaveText('Public deck 4');
 await expect(field).toHaveValue('deck 4');
 await expect(page.locator('#directory-order')).toHaveAttribute('aria-pressed','true');
});

test('Builder keeps the active Deck or Search line at the bottom through scrolling and resizing',async({page})=>{
  const deck=createDeck('expanded');
  deck.cards=catalog.filter(c=>c.type==='Energy Combat').slice(0,20).map(c=>({...snapshot(c),qty:1}));
  await account(page,{active:deck.id,decks:[deck]});
  await page.route('**/assets/cards/**',route=>route.fulfill({path:'public/apple-touch-icon.png'}));
  await page.setViewportSize({width:800,height:1000});
  await page.goto('/decks/?view=builder');
  const bar=page.locator('#builder-view .mobile-tabs');
  await expect(bar).toBeVisible();
  for(const [tab,width,height,inset] of [['deck',800,1000,10],['cards',800,1090,30],['deck',390,750,34]]){
    await page.setViewportSize({width,height});
    await bar.evaluate((el,px)=>el.style.setProperty('--tab-bottom',px+'px'),inset);
    const button=page.locator('#'+tab+'-tab');
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed','true');
    await page.evaluate(()=>window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}));
    const {bottom,line,offset}=await bar.evaluate(el=>{
      const style=getComputedStyle(el,'::after');
      return {bottom:el.getBoundingClientRect().bottom,line:[style.position,style.bottom,style.height],offset:parseFloat(style.left)};
    });
    expect(await page.evaluate(()=>scrollY)).toBeGreaterThan(0);
    expect(bottom).toBeCloseTo(height,1);
    expect(line).toEqual(['absolute','0px','4px']);
    expect(offset).toBeCloseTo(tab==='deck'?0:width/2,1);
    const bounds=await button.boundingBox();
    expect(bounds.y+bounds.height).toBeLessThanOrEqual(height-inset);
  }
});

test('Builder fills consecutive rows across card types in both decks under the site security policy',async({page})=>{
  const policy=(await readFile(new URL('../public/_headers',import.meta.url),'utf8')).match(/Content-Security-Policy: (.+)/)[1];
  await page.route('**/decks/?view=builder',async route=>{
    const response=await route.fetch();
    await route.fulfill({response,headers:{...response.headers(),'content-security-policy':policy}});
  });
  const deck=createDeck('expanded');
  const copies=(id,qty=1)=>({...snapshot(byId.get(id)),qty});
  const combat=(type,n)=>catalog.filter(c=>c.set==='Baby Saga'&&c.type===type).slice(0,n);
  const ground='android-007-blasted-land';
  deck.cards=[copies(ground,2),copies('baby-112-black-star-dragon-ball-3'),copies('baby-184-black-star-dragon-ball-5'),
    copies('baby-186-black-star-dragon-ball-7'),...combat('Energy Combat',7).map((c,i)=>copies(c.id,i===0?1:3)),
    ...combat('Physical Combat',18).map((c,i)=>copies(c.id,i===0?2:3))];
  deck.senseiDeck=[copies(ground),copies('baby-185-black-star-dragon-ball-6'),copies('shadow-dragon-239-majin-destruction'),
    copies('majin-buu-105-saiyan-ki-ball'),copies('movie7-m19-straining-spirit-bomb-move'),
    ...combat('Physical Combat',26).slice(18).map(c=>copies(c.id))];
  const state=await account(page,{active:deck.id,decks:[deck]});
  await page.route('**/assets/cards/**',route=>route.fulfill({path:'public/apple-touch-icon.png'}));
  await page.goto('/decks/?view=builder');
  await expect(page.locator('#life-count')).toHaveText('77');
  await expect(page.locator('#sensei-count')).toHaveText('13');
  const life=page.locator('#life-list .deck-row'),side=page.locator('#sensei-list .deck-row');
  await expect(life).toHaveCount(deck.cards.length);
  await expect(side).toHaveCount(deck.senseiDeck.length);
  await expect(life.last()).toBeVisible();
  await expect(side.last()).toBeVisible();
  for(const [width,columns] of [[320,3],[390,3],[540,4],[800,5],[1440,5]]){
    await page.setViewportSize({width,height:1000});
    for(const rows of [life,side]){
      const boxes=await rows.evaluateAll(all=>all.map(el=>el.getBoundingClientRect().toJSON()));
      for(const [i,box] of boxes.entries()){
        expect(box.x).toBeCloseTo(boxes[i%columns].x,1);
        expect(box.y).toBeCloseTo(boxes[i-i%columns].y,1);
        if(i%columns)expect(box.x).toBeGreaterThan(boxes[i-1].right);
        else if(i)expect(box.y).toBeGreaterThan(boxes[i-1].bottom);
      }
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
  await page.locator('#builder-list').click();
  await expect(page.locator('#sensei-list h3').first()).toBeVisible();
  await page.locator('#builder-grid').click();
  await expect(life).toHaveCount(deck.cards.length);
  await expect(side).toHaveCount(deck.senseiDeck.length);
  expect(state.posts).toBe(0);
});

test('Builder fits five starters and shows the full Life Deck without changing what gets saved', async({page})=>{
  const deck=createDeck('expanded');
  deck.name='2003 Expanded Regional Winner List';
  const mp=['ca1','ca2','ca3'].map(n=>snapshot(byId.get('cosmic-anthology-'+n+'-supreme-west-kai')));
  deck.personalities=[...mp,null,null];
  deck.mastery=snapshot(byId.get('majin-buu-142-orange-style-mastery'));
  deck.sensei=snapshot(byId.get('kid-buu-125-piccolo-sensei'));
  deck.tokui='Orange';
  const balls=['073','075','122'].map((n,i)=>byId.get('cell-'+n+'-dende-dragon-ball-'+(3+i*2)));
  const drills=catalog.filter(c=>c.type==='Drill'&&c.style==='Orange'&&c.set==='Saiyan Saga');
  deck.cards=[...balls,...drills].map(c=>({...snapshot(c),qty:1}));
  const state=await account(page,{active:deck.id,decks:[deck]});
  await page.route('**/assets/cards/**',route=>route.fulfill({path:'public/apple-touch-icon.png'}));
  await page.setViewportSize({width:800,height:1280});
  await page.goto('/decks/?view=builder');
  const summary=page.locator('#deck-name-copy');
  await expect(summary).toHaveText(deck.name);
  await page.evaluate(()=>document.fonts.ready);
  const grid=page.locator('.starting-lineup .row-thumbnail');
  await expect(grid).toHaveCount(5);
  const widths=await grid.evaluateAll(rows=>rows.map(el=>el.getBoundingClientRect().width));
  expect(Math.min(...widths)).toBeGreaterThan(120);
  expect(Math.max(...widths)-Math.min(...widths)).toBeLessThan(1);
  const visible=page.locator('#life-list .deck-row');
  await expect(visible).toHaveCount(deck.cards.length);
  await expect(visible.last()).toBeVisible();
  await expect(page.locator('#expand-life')).toHaveCount(0);
  await page.locator('.deck-section summary').click();
  await expect(visible.first()).toBeHidden();
  await page.locator('#add-life').click();
  await expect(page.locator('#browse-panel')).toBeVisible();
  await expect(page.locator('#destination')).toHaveValue('cards');
  await page.locator('#deck-tab').click();
  await page.locator('.deck-section summary').click();
  await expect(visible.last()).toBeVisible();
  await expect(page.locator('#sensei-list')).toBeHidden();
  await page.locator('#sensei-section summary').click();
  await expect(page.locator('#sensei-list')).toBeVisible();
  expect(state.posts).toBe(0);
  await visible.first().getByRole('button',{name:/Remove one/}).click();
  await expect.poll(()=>state.data.decks[0].cards.length).toBe(deck.cards.length-1);
  expect(state.data.decks[0].cards.at(-1).id).toBe(deck.cards.at(-1).id);
  for(const width of [320,390,800,1101,1440]){
    await page.setViewportSize({width,height:980});
    await expect(page.locator('#deck-panel')).toBeVisible();
    expect(await page.locator('#browse-panel').isVisible()).toBe(width>1100);
    expect(await summary.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
});
