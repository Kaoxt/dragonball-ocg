import {test,expect} from '@playwright/test';
import {DatabaseSync} from 'node:sqlite';
import {database} from '../src/community/database.js';
import {arenaLearningSchema, recordMultiplayer, startPractice, finishPractice} from '../src/community/arena-learning.js';

import {existsSync,readFileSync} from 'node:fs';
import {catalog} from '../public/cards/catalog.js';
import {isPersonality} from '../public/cards/card-types.js';
import {portraitCharacter,portraitUrl} from '../public/arena-portraits.js';
const productionCsp=readFileSync(new URL('../public/_headers',import.meta.url),'utf8').match(/Content-Security-Policy: (.+)/)[1];

test('published Main Personalities resolve to shared character artwork', () => {
 const portraits = new Map();
 for (const card of catalog.filter(isPersonality)) {
  const character = portraitCharacter(card);
  const src = portraitUrl(character);
  expect(src,card.id).toBeTruthy();
  portraits.set(character,src);
 }
 for (const [character,src] of portraits) {
  expect(existsSync(new URL('../public'+src,import.meta.url)),character).toBe(true);
 }
 const portraitFor = id => portraitUrl(portraitCharacter({id}));
 for (const id of ['saiyan-158-goku','frieza-125-super-saiyan-goku','baby-ht1-goku-the-victorious']) {
  expect(portraitFor(id)).toBe('/arena/portraits/goku.webp');
 }
 expect(portraitFor('fusion-099-den-goku')).toBe('/arena/portraits/den-goku.webp');
 expect(portraitFor('unknown-personality')).toBeNull();
});

test.beforeEach(async({page})=>{
 await page.route('**/arena/',async route=>{
  const response=await route.fetch();
  await route.fulfill({response,headers:{...response.headers(),'content-security-policy':productionCsp}});
 });
 await page.route('**/api/auth/session',r=>r.fulfill({json:{user:{displayName:'Kaoxt',avatarUrl:''}}}));
});
async function start(page,testInfo) {
 await page.goto('/arena/');await expect(page.locator('#arena-results')).toBeHidden();await page.locator('#open-practice').click();await page.selectOption('#arena-format','z');await page.locator('#practice').click();await page.locator('#start-practice-match').click();
 if(testInfo){
  const mark=page.locator('#arena-matchup .matchup-vs img');
  await expect(mark).toHaveAccessibleName('VS');
  await expect(mark).toBeInViewport({ratio:1});
  await page.locator('#arena-matchup').screenshot({path:testInfo.outputPath('character-intro.png'),animations:'disabled'});
 }
 await expect(page.locator('#arena-matchup')).toBeHidden();await expect(page.locator('#hand .card')).toHaveCount(3);
 await expect(page.locator('#arena-draw-layer')).toBeHidden();
}
test('physical attack tab shows the current table and slides back without leaving the mat',async({page},testInfo)=>{
 test.setTimeout(60000);
 await page.setViewportSize({width:800,height:1140});
 await page.emulateMedia({reducedMotion:'reduce'});
 await start(page);
 const tab=page.locator('#open-attack-table'),drawer=page.locator('#attack-table-drawer');
 await expect(tab).toBeInViewport({ratio:.99});
 await expect(tab).toHaveText('PAT A');
 await expect(tab.locator('svg')).toBeVisible();
 await expect(tab).toHaveAttribute('aria-expanded','false');
 await page.screenshot({path:testInfo.outputPath('attack-tab-tablet.png')});
 await page.emulateMedia({reducedMotion:'no-preference'});
 await tab.click();
 await expect(tab).toHaveAttribute('aria-expanded','true');
 await expect(drawer).toBeVisible();
 await expect(drawer).toHaveCSS('animation-name','at-slide-in');
 const hide=drawer.getByRole('button',{name:'Hide Physical Attack Table'});
 await expect(hide).toBeFocused();
 await hide.click();
 await expect(drawer).toBeHidden();
 await expect(tab).toHaveAttribute('aria-expanded','false');
 await expect(tab).toBeFocused();
 await page.keyboard.press('Enter');
 await expect(drawer).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(drawer).toBeHidden();
 await expect(tab).toBeFocused();
});
for(const width of [320,390,1440])test(`character HUD, card proportions and neutral hand at ${width}px`,async({page},testInfo)=>{
 await page.setViewportSize({width,height:900});await page.emulateMedia({reducedMotion:'reduce'});await start(page,width===390?testInfo:null);
 const mat=page.locator('.shared-playmat');
 // The page stays flat at every breakpoint. The mat and portrait art are independent.
 await expect(page.locator('body')).toHaveCSS('background-color','rgb(21, 22, 26)');
 await expect(page.locator('body')).toHaveCSS('background-image','none');
 expect(await page.locator('body').evaluate(el=>getComputedStyle(el,'::before').backgroundImage)).toBe('none');
 expect(await page.locator('body').evaluate(el=>getComputedStyle(el,'::after').content)).toBe('none');
 for(const side of await page.locator('.player-field').all()){
  const card=side.locator('.starting-slot[data-zone=mp]>.card'),readout=side.locator('.mp-readout');
  await expect(card).not.toHaveAttribute('data-movable');await expect(side.locator('[data-zone=mastery]>.card')).not.toHaveAttribute('data-movable');
  const portraitImage = side.locator('.player-avatar');
  await expect(portraitImage).toHaveAttribute('src',/\/arena\/portraits\/(goku|vegeta)\.webp$/);
  await portraitImage.evaluate(image=>image.decode());
  await expect(side.locator('.hand-size')).toHaveText(/^\d+$/);await expect(side.locator('.hand-size')).toHaveAttribute('aria-label',/^Hand:/);
  await expect(side.locator('.anger-readout')).toHaveText(/^\d+$/);
  await expect(side.locator('.arena-dock .mp-readout')).toHaveCount(0);
  await expect(side.locator('.player-badge .mp-readout')).toHaveCount(1);
  await expect(side.locator('.character-power>strong')).toHaveText(/^[\d,]+$/);
  await expect(readout).toHaveText(/^\d+$/);
  await expect(readout.locator('strong')).toHaveAttribute('aria-label',/^\d+ stages? above 0$/);
  for (const number of [readout.locator('strong'),side.locator('.character-power strong'),side.locator('.hand-size b')]) {
    expect(await number.evaluate(el=>getComputedStyle(el).fontFamily)).toContain('Arena Battle Numerals');
  }
  const bounds=await side.evaluate(el=>Object.fromEntries(['player-meta','player-identity','player-badge','mp-readout','character-avatar','badge-stats'].map(cls=>{const r=el.querySelector('.'+cls).getBoundingClientRect();return [cls,{x:r.x,y:r.y,right:r.right,bottom:r.bottom,height:r.height}]})));
  const b=bounds['player-badge'],r=bounds['mp-readout'];
  const art=await side.locator('.character-art').boundingBox(),power=await side.locator('.character-power strong').boundingBox();
  const portrait=await portraitImage.boundingBox(),strip=await side.locator('.character-power').boundingBox();
  expect(portrait.y).toBeCloseTo(art.y,0);
  expect(portrait.y+portrait.height).toBeGreaterThanOrEqual(strip.y+4);
  expect(portrait.width).toBeLessThanOrEqual(bounds['character-avatar'].right-bounds['character-avatar'].x);
  await expect(side.locator('.character-art')).toHaveCSS('overflow','visible');
  expect(power.y).toBeGreaterThanOrEqual(art.y+art.height);
  expect(r.x).toBeGreaterThanOrEqual(b.x);expect(r.right).toBeLessThanOrEqual(b.right+1);
  expect(r.y).toBeGreaterThanOrEqual(b.y);expect(r.bottom).toBeLessThanOrEqual(b.bottom+1);
  const opponent=await side.evaluate(el=>el.classList.contains('opponent'));
  expect(Math.abs(opponent?bounds['player-identity'].right-b.right:b.x-bounds['player-identity'].x)).toBeLessThan(1);
  for(const area of ['mp','mastery','deck','discard','removed','senseiDeck']){
   const surface=side.locator(`.arena-dock [data-zone=${area}]`).locator('.card,.pile-cover').first();
   const ratio=await surface.evaluate(el=>el.offsetWidth/el.offsetHeight);expect(Math.abs(ratio-5/7)).toBeLessThan(.025);
  }
 }
 const portraits=await page.locator('.player-badge .character-avatar').evaluateAll(els=>els.map(el=>{
  const image=el.querySelector('img'),art=el.querySelector('.character-art');
  return {loaded:image.complete && image.naturalWidth>0, color:getComputedStyle(el).getPropertyValue('--character-color'),splash:getComputedStyle(el,'::before').backgroundImage,ratio:parseFloat(getComputedStyle(image).width)/parseFloat(getComputedStyle(art).width),top:parseFloat(getComputedStyle(image).top)};
 }));
 expect(portraits[0].color).not.toBe(portraits[1].color);
 for(const portrait of portraits){expect(portrait.color).toMatch(/^#[a-f\d]{6}$/i);expect(portrait.splash).toContain('linear-gradient');expect(portrait.loaded).toBe(true);expect(portrait.ratio).toBeCloseTo(1);expect(portrait.top).toBe(0);}
 const scales=await page.locator('#hand .card').evaluateAll(cards=>cards.map(c=>Math.hypot(new DOMMatrix(getComputedStyle(c).transform).a,new DOMMatrix(getComputedStyle(c).transform).b)));
 expect(scales.every(s=>s<=1.001)).toBe(true);
 const bounds=await page.locator('#hand').evaluate(hand=>{
   const fan=hand.getBoundingClientRect();
   return [...hand.querySelectorAll('.card')].map(card=>{
     const r=card.getBoundingClientRect();
     const visibleHeight=Math.min(r.bottom,fan.bottom)-Math.max(r.top,fan.top);
     return r.left>=fan.left-1 && r.right<=fan.right+1 && visibleHeight>=fan.height*.65 &&
       r.bottom>fan.bottom && card.offsetHeight<card.offsetWidth*1.4;
   });
 });
 expect(bounds).toEqual([true,true,true]);
 const stacking=await page.locator('#hand .hand-slot').evaluateAll(slots=>slots.map(s=>Number(s.style.zIndex)));expect(stacking[2]).toBeGreaterThan(stacking[1]);
 await mat.screenshot({path:testInfo.outputPath(`character-table-${width}.png`),animations:'disabled'});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 const mp=page.locator('.player-field:not(.opponent) [data-zone=mp]>.card');await mp.scrollIntoViewIfNeeded();const rect=await mp.boundingBox();
 await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);await page.mouse.down();await page.mouse.move(rect.x+50,rect.y-70,{steps:5});await page.mouse.up();
 await expect(page.locator('.drag-ghost')).toHaveCount(0);await expect(mp).toBeVisible();
});

test('the turn lights the acting player’s panel and long usernames fit both sides',async({page},testInfo)=>{
 await page.setViewportSize({width:960,height:1000});
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.goto('/arena/');await page.locator('#open-practice').click();await page.selectOption('#arena-format','z');await page.locator('#practice').click();
 const badges=page.locator('#board .player-badge');
 const active=page.locator('#board .player-badge[aria-current=true]');
 await expect(badges).toHaveCount(2);
 await expect(active).toHaveCount(0);
 await page.locator('#start-practice-match').click();
 await expect(page.locator('#arena-matchup')).toBeHidden();
 await expect(page.locator('#turn-bar')).toContainText('Planning');
 await page.evaluate(()=>document.fonts.ready);
 const shortWidths=await badges.evaluateAll(els=>els.map(el=>el.getBoundingClientRect().width));
 const names=['W'.repeat(23)+'A','W'.repeat(23)+'B'];
 await page.evaluate(names=>{
  const key='score-arena-session-v1',saved=JSON.parse(sessionStorage.getItem(key)),g=saved.game;
  delete g.computerSeat;g.turn=0;g.combatActor=0;g.phase='Combat';g.combatPasses=0;
  g.players.forEach((p,i)=>{p.name=names[i];});
  g.players[1].zones.hand=g.players[1].zones.deck.splice(0,5);
  sessionStorage.setItem(key,JSON.stringify(saved));
 },names);
 await page.reload();
 await expect(active.locator('.player-name')).toHaveText(names[0]);
 await page.evaluate(()=>document.fonts.ready);
 const longWidths=await badges.evaluateAll(els=>els.map(el=>el.getBoundingClientRect().width));
 longWidths.forEach((width,i)=>expect(width).toBeGreaterThan(shortWidths[i]));
 await page.locator('#turn-bar [data-action=passAttack]').click();
 await expect(active.locator('.player-name')).toHaveText(names[1]);
 await expect(page.locator('#turn-bar h2')).toContainText(names[1]);
 expect(await active.evaluate(el=>getComputedStyle(el,'::after').clipPath)).toContain('polygon');
 expect(await badges.last().evaluate(el=>getComputedStyle(el,'::after').content)).toBe('none');
 for(const width of [320,390,768,960,1440]){
  await page.setViewportSize({width,height:1000});
  for(const badge of await badges.all()){
   const fits=await badge.evaluate(el=>{
    const mat=el.closest('.shared-playmat').getBoundingClientRect(),box=el.getBoundingClientRect();
    const name=el.querySelector('.player-name'),stats=el.querySelector('.badge-stats').getBoundingClientRect();
    const avatar=el.querySelector('.character-avatar').getBoundingClientRect(),range=document.createRange();
    range.selectNodeContents(name);
    const separate=(a,b)=>a.right<=b.left+1 || a.left>=b.right-1 || a.bottom<=b.top+1 || a.top>=b.bottom-1;
    return box.left>=mat.left && box.right<=mat.right+1 && name.scrollWidth<=name.clientWidth+1 &&
      [...range.getClientRects()].every(line=>line.left>=box.left && line.right<=box.right+1 && line.top>=box.top && line.bottom<=box.bottom+1 && separate(line,avatar) && separate(line,stats));
   });
   expect(fits,`full username and stats at ${width}px`).toBe(true);
  }
  const hand=await page.locator('.opponent-hand-backs').boundingBox(),hud=await badges.first().boundingBox();
  expect(hand.y>=hud.y+hud.height-1 || hand.x+hand.width<=hud.x+1).toBe(true);
  const fan=await page.locator('#hand').boundingBox(), self=await badges.last().boundingBox();
  const portrait=await badges.last().locator('.character-avatar').boundingBox();
  expect(fan.x>=self.x+self.width || fan.y+fan.height<=Math.min(self.y,portrait.y)+1).toBe(true);
  expect(await page.locator('.player-field:not(.opponent) .player-meta').evaluate(el=>Number(getComputedStyle(el).zIndex)))
   .toBeGreaterThan(await page.locator('.player-hand').evaluate(el=>Number(getComputedStyle(el).zIndex)));
  if(width===390 || width===960) await page.locator('.shared-playmat').screenshot({path:testInfo.outputPath(`turn-panel-${width}.png`),animations:'disabled'});
 }
 await page.locator('#battle-log-toggle').click();
 await page.locator('#switch-seat').click();
 await expect(page.locator('.player-field:not(.opponent) .player-badge')).toHaveAttribute('aria-current','true');
 await page.locator('#concede').click();await page.locator('#confirm-concede').click();
 await expect(page.locator('#arena-results')).toBeVisible();await expect(active).toHaveCount(0);
});

test('Battle Pausing in Playtest draws two discards, raises the opposing MP and banishes automatically',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.emulateMedia({reducedMotion:'reduce'});
 await start(page);
 const event='saiyan-204-battle-pausing', lower='saiyan-006-red-lunge-punch', upper='frieza-005-red-energy-disk';
 await page.evaluate(async({event,lower,upper})=>{
  const {catalog}=await import('/cards/catalog.js');
  const key='score-arena-session-v1',saved=JSON.parse(sessionStorage.getItem(key)),game=saved.game;
  const card=id=>({...catalog.find(c=>c.id===id),uid:crypto.randomUUID()});
  Object.assign(game,{phase:'Combat',turn:0,combatActor:0,combatPasses:0});
  const [player,opponent]=game.players;
  player.zones.hand=[card(event)];
  player.zones.discard=[card(lower),card(upper)];
  opponent.zones.hand=[];
  opponent.stages=2;
  sessionStorage.setItem(key,JSON.stringify(saved));
 },{event,lower,upper});
 await page.reload();
 const stages=page.locator('.opponent .mp-readout strong');
 await expect(stages).toHaveText('2');
 await page.locator('#hand .card').click();
 await page.locator('#inspect [data-card-action="play"]').click();
 await expect(page.locator('#hand .card')).toHaveCount(2);
 const result=await page.evaluate(()=>{
  const {game}=JSON.parse(sessionStorage.getItem('score-arena-session-v1'));
  const {hand,discard,removed}=game.players[0].zones;
  return {hand:hand.map(c=>c.id),discard:discard.length,removed:removed.map(c=>c.id),
    stages:game.players[1].stages,prompt:game.pendingPower?.prompt};
 });
 expect(result).toEqual({hand:[upper,lower],discard:0,removed:[event],stages:7,prompt:undefined});
 await expect(stages).toHaveText('7');
 await expect(page.locator('#power-response')).toBeHidden();
});

test('legal cards pulse, used Mastery stops, upright attacks show damage',async({page},testInfo)=>{
 await page.setViewportSize({width:390,height:844});await page.emulateMedia({reducedMotion:'reduce'});await start(page);
 await page.evaluate(async()=>{
  const{catalog}=await import('/cards/catalog.js');const k='score-arena-session-v1',s=JSON.parse(sessionStorage.getItem(k)),g=s.game,p=g.players[0];
  g.phase='Combat';g.turn=0;g.combatActor=0;p.stages=10;
  const c=id=>({...catalog.find(c=>c.id===id),uid:crypto.randomUUID()});
  p.zones.hand=[c('frieza-005-red-energy-disk')];p.zones.discard=[c('saiyan-006-red-lunge-punch')];
  p.zones.noncombat=[c('frieza-013-empowerment')];sessionStorage.setItem(k,JSON.stringify(s));
 });await page.reload();
 const mastery=page.locator('.player-field:not(.opponent) [data-zone=mastery]>.card');
 await expect(mastery).toHaveClass(/is-available/);await expect(page.locator('#hand .card')).toHaveClass(/is-available/);
 await expect(page.locator('.opponent .is-available')).toHaveCount(0);
 await mastery.click();await page.getByRole('button',{name:'Use Mastery Power',exact:true}).click();
 await expect(mastery).not.toHaveClass(/is-available/);
 await page.evaluate(async()=>{const k='score-arena-session-v1',s=JSON.parse(sessionStorage.getItem(k));s.game.combatActor=0;sessionStorage.setItem(k,JSON.stringify(s));});await page.reload();
 await page.locator('#hand .card').click();
 await expect(page.locator('#inspect')).toHaveText('If unblocked · 7 life cards');
 await page.locator('#close-card-zoom').click();
 await page.locator('#hand .can-attack').press('Shift+Enter');
 const reveal=page.locator('#arena-play-reveal');await expect(reveal).toBeVisible();
 const art=reveal.locator('.arena-play-reveal-art');expect(await art.evaluate(el=>getComputedStyle(el).transform)).toBe('none');
 await expect(reveal.locator('#arena-play-reveal-destination')).toHaveText('Damage · 7 life cards');
 expect(await reveal.locator('.arena-play-reveal-caption').evaluate(el=>getComputedStyle(el).clipPath)).toBe('none');
 await reveal.screenshot({path:testInfo.outputPath('upright-play.png'),animations:'disabled'});
});
for(const win of [true,false])test(`match ${win?'victory':'defeat'} opens celebration then results and Battle Log`,async({page},testInfo)=>{
 await page.setViewportSize({width:390,height:844});await page.emulateMedia({reducedMotion:'reduce'});await start(page);
 if(win){
  await page.evaluate(()=>{const k='score-arena-session-v1',s=JSON.parse(sessionStorage.getItem(k));delete s.game.computerSeat;s.seat=1;sessionStorage.setItem(k,JSON.stringify(s));});
  await page.reload();
 }
 await page.locator('#concede').click();await page.locator('#confirm-concede').click();
 // In practice the currently selected seat is the conceding player; switch to
 // the winning seat in the saved state to exercise the winner's live view too.
 if(win){await page.evaluate(()=>{const k='score-arena-session-v1',s=JSON.parse(sessionStorage.getItem(k));s.seat=0;sessionStorage.setItem(k,JSON.stringify(s));});await page.reload();}
 const result=page.locator('#arena-results');await expect(result).toBeVisible();await expect(result.locator('h2')).toHaveText(win?'WIN':'LOSE');await expect(result.locator('.results-heading>p')).toHaveText('Kaoxt');
 const scores=result.locator('.results-heading .series-wins'), expected=win?['1','0']:['0','1'];
 await expect(scores).toHaveText(expected);
 const title=result.locator('#match-result-title img');
 await expect(title).toHaveAttribute('src',win?'/arena/result-win.svg':'/arena/result-lose.svg');
 await expect.poll(()=>title.evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
 await expect(title).toBeInViewport({ratio:1});
 await expect(result.locator('.results-proceed')).toBeInViewport({ratio:1});
 await result.screenshot({path:testInfo.outputPath(win?'victory.png':'defeat.png'),animations:'disabled'});
 await result.locator('.results-proceed').click();await expect(result.locator('.results-details > span').first()).toHaveText(/^\d+ turns?$/);
 await expect(scores).toHaveText(expected);
 await result.screenshot({path:testInfo.outputPath('results-summary.png'),animations:'disabled'});
 await result.getByRole('button',{name:'Battle Log',exact:true}).click();await expect(result.locator('.results-log')).toContainText('conceded the game');
 await result.getByRole('button',{name:'Back to Results'}).click();await result.getByRole('button',{name:'View Table'}).click();await expect(result).toBeHidden();
 await page.getByRole('button',{name:'Match Results',exact:true}).click();await expect(result.locator('.results-proceed')).toBeVisible();
 await expect(scores).toHaveText(expected);
 await page.reload();await expect(result.locator('.results-details')).toBeVisible();
 await expect(result.locator('.results-proceed')).toBeHidden();
 await expect(scores).toHaveText(expected);
});

async function issueBoard(page,admin=true){
 const categories=[{id:5,section_id:1,name:'Feedback and Suggestions'},
  {id:17,section_id:1,parent_id:5,is_issue_forum:1,name:'Game Bugs and Issues'}];
 const board={categories,sections:[{id:1,name:'Community'}],authenticated:true,isAdmin:admin,canPost:true,postingOpen:true,
  topics:[],total:0,page:1,pageSize:25,totalPages:1};
 await page.route('**/api/forum?*',route=>{
  const view=new URL(route.request().url()).searchParams.get('view');
  return ['categories','list'].includes(view)?route.fulfill({json:board}):route.fallback();
 });
}

async function expectTabsToFit(tabs){
 await tabs.evaluate(()=>document.fonts.ready);
 expect(await tabs.evaluate(nav=>nav.scrollWidth<=nav.clientWidth && document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 expect(await tabs.locator('a').evaluateAll(links=>links.every(el=>{
  const label=document.createRange();
  label.selectNodeContents(el);
  return label.getBoundingClientRect().width<=el.clientWidth;
 }))).toBe(true);
}

test('Settings tabs fit and every overview chevron matches its link',async({page})=>{
 const user={id:'test-account',username:'tester',displayName:'Tester',memberId:'test-member',isAdmin:true};
 await page.route('**/api/auth/session',route=>route.fulfill({json:{user}}));
 await page.goto('/account/');
 const tabs=page.getByRole('navigation',{name:'Account settings'});
 const shortcuts=page.locator('.settings-shortcuts a');
 await expect(tabs.getByRole('link')).toHaveCount(5);
 await expect(shortcuts).toHaveCount(5);
 for(const width of [320,390,800,1280]){
  await page.setViewportSize({width,height:844});
  await expectTabsToFit(tabs);
  expect(await shortcuts.evaluateAll(links=>links.every(link=>{
   const arrow=getComputedStyle(link.querySelector('svg:last-child'));
   return arrow.stroke===getComputedStyle(link).color;
  }))).toBe(true);
 }
});

test('Admin dashboard links to Forum AdminCP and keeps upload drafts across tabs',async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.route('**/api/auth/session',route=>route.fulfill({json:{user:{id:'test-account',displayName:'Administrator',isAdmin:true}}}));
 let requests=0;
 await page.route('**/api/admin/uploads',route=>{requests++;return route.fulfill({json:{storageReady:true,files:[]}});});
 await page.goto('/admin/');
 const current=page.locator('.admin-tabs [aria-current=page]');
 const tabs=page.getByRole('navigation',{name:'Admin tools'});
 const shortcuts=page.locator('.admincp-shortcuts a');
 await expect(shortcuts).toHaveCount(6);
 for(const width of [390,320,800,1280]){
  await page.setViewportSize({width,height:844});
  await expect(current).toHaveId('dashboard-tab');
  await expectTabsToFit(tabs);
  const face=await current.evaluate(el=>{
   const style=getComputedStyle(el,'::before');
   return {fill:style.backgroundColor,transform:style.transform};
  });
  expect(face.fill).toBe('rgb(85, 91, 100)');
  expect(face.transform).toMatch(/^matrix\(1, 0, -/);
  expect(await shortcuts.evaluateAll(links=>links.every(link=>{
   const arrow=getComputedStyle(link,'::after'),color=getComputedStyle(link).color;
   return arrow.borderTopColor===color&&arrow.borderRightColor===color;
  }))).toBe(true);
 }
 await page.setViewportSize({width:390,height:844});
 const heading=page.getByRole('heading',{level:1,name:'Admin',exact:true});
 await expect(heading.locator('img')).toHaveAttribute('src','/assets/news/alternate/headings/admin.svg');
 await expect(tabs.getByRole('link')).toHaveText(['Dashboard','Forum AdminCP','File uploads']);
 const dashboard=page.locator('#dashboard');
 await expect(dashboard.getByRole('heading',{name:'Overview'})).toBeVisible();
 await expect(dashboard.getByRole('link').nth(0)).toHaveAccessibleName('News Topic');
 await expect(dashboard.getByRole('link').nth(1)).toHaveAccessibleName('E-Mail Inbox');
 await expect(dashboard.getByRole('link',{name:'E-Mail Inbox'})).toHaveAttribute('href','/mail/');
 await expect(dashboard.getByRole('link',{name:'Manage forums'})).toHaveCount(0);
 const topics=dashboard.getByRole('link',{name:/Topics & news/});
 const colors=()=>topics.evaluate(link=>[link,link.querySelector('svg')].map(el=>{
  const style=getComputedStyle(el);
  return [style.color,style.backgroundColor,style.backgroundImage];
 }));
 const normal=await colors();
 await topics.hover();
 expect(await colors()).toEqual(normal);
 await expect(dashboard.getByRole('link',{name:/Find a member/})).toHaveAttribute('href','/forums/admin/#members');
 await expect(dashboard.getByRole('link',{name:/Moderators/})).toHaveAttribute('href','/forums/admin/#moderators');
 expect(requests).toBe(0);
 await page.locator('#uploads-tab').click();
 await expect(page.locator('#upload-form')).toBeVisible();
 await expect(current).toHaveId('uploads-tab');
 await expect(dashboard).toBeHidden();
 await page.locator('#batch-label').fill('Test cards');
 await page.locator('#dashboard-tab').click();
 await expect(page.locator('#upload-form')).toBeHidden();
 await page.goBack();
 await expect(page.locator('#batch-label')).toHaveValue('Test cards');
 await expect(page.locator('#storage-status')).toHaveText('Storage connected');
 expect(requests).toBe(1);
});

test('Arena reports are admin-only and export the selected match with comments and its battle log',async({page},testInfo)=>{
 await page.setViewportSize({width:390,height:844});
 await page.emulateMedia({reducedMotion:'reduce'});
 let isAdmin=false;
 const timestamp=Date.UTC(2026,11,27,15,30);
 const summary={id:42,topicId:86,issueStatus:'open',createdAt:timestamp,reporter:'TestPlayer',mode:'multiplayer',format:'expanded',turnNumber:2,phase:'Combat',
   comment:'Could not block <b data-test-markup>Red Energy Disk</b>.'};
 const report={...summary,matchId:'908819eb-a649-4588-afc1-30a594f5d477',version:17,status:'playing',seat:1,
   players:[
     {name:'Player one',personality:'Goku',level:1,anger:0,stages:4,handCount:3,deckCount:46},
     {name:'TestPlayer',personality:'Vegeta',level:2,anger:1,stages:6,handCount:2,deckCount:45}
   ],
   log:[{at:timestamp-2000,text:'Player one entered Combat.'},{at:timestamp-1000,text:'Player one used Red Energy Disk.'}],
   lastError:'The attack changed.'};
 const requests=[];
 await issueBoard(page);
 await page.route('**/api/auth/session',route=>route.fulfill({json:{user:{id:'test-account',displayName:'Administrator',isAdmin}}}));
 await page.route('**/api/admin/uploads',route=>route.fulfill({json:{storageReady:true,files:[]}}));
 await page.route('**/api/admin/arena-reports*',route=>{
  const params=new URL(route.request().url()).searchParams;
  requests.push(params.toString());
  if(params.get('id')==='42')return route.fulfill({json:{report}});
  if(params.get('before')==='42')return route.fulfill({json:{reports:[{...summary,id:41,createdAt:timestamp-5000,comment:''}],nextBefore:null}});
  return route.fulfill({json:{reports:[summary],nextBefore:42}});
 });
 await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copiedReport=text;}}}));
 await page.goto('/admin/#arena-reports');
 await expect(page.locator('#admin-account')).toBeVisible();
 await expect(page.locator('#arena-reports')).toHaveCount(0);
 expect(requests).toHaveLength(0);
 isAdmin=true;
 await page.goto('/admin/');
 await page.locator('#dashboard').getByRole('link',{name:'Game Bugs and Issues'}).click();
 await page.getByRole('button',{name:'Report history'}).click();
 await expect(page).toHaveURL(/#list\?category=17$/);
 const list=page.locator('#arena-report-list button[data-report-id]');
 await expect(list).toHaveCount(1);
 await page.locator('#more-reports').click();
 await expect(list).toHaveCount(2);
 await expect(page.locator('#more-reports')).toBeHidden();
 await page.locator('#arena-report-list button[data-report-id="42"]').click();
 const dialog=page.locator('#arena-details-dialog');
 await expect(dialog).toBeVisible();
 await expect(dialog.locator('#report-comment')).toContainText(summary.comment);
 await expect(page.locator('[data-test-markup]')).toHaveCount(0);
 await expect(dialog.locator('#report-error')).toContainText(report.lastError);
 await expect(dialog.locator('#report-players')).toContainText('Vegeta');
 await expect(dialog.locator('#report-log li')).toHaveCount(2);
 await expect(dialog.locator('#report-log li').last()).toContainText(report.log[1].text);
 await dialog.screenshot({path:testInfo.outputPath('arena-report-mobile.png'),animations:'disabled'});
 await expect(dialog.locator('#report-issue-link')).toHaveAttribute('href','/forums/topic/86');
 await page.locator('#copy-report').click();
 await expect.poll(()=>page.evaluate(()=>JSON.parse(window.copiedReport||'null'))).toEqual(report);
 const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#download-report').click()]);
 expect(JSON.parse(readFileSync(await download.path(),'utf8'))).toEqual(report);
 await page.locator('#close-report').click();
 await expect(dialog).toBeHidden();
 await page.goto('/admin/#arena-reports');
 await expect(list).toHaveCount(1);
 await expect(page).toHaveURL(/#list\?category=17$/);
});

test('admin can confirm a legacy Arena reporter, reply privately and keep the diagnostic export separate',async({page},testInfo)=>{
 await page.setViewportSize({width:390,height:844});
 const createdAt=Date.UTC(2026,11,29),candidate={memberId:'player-id',name:'Test Player'};
 const report={id:3,comment:'Opponent stayed at level 3.',reporter:candidate.name,createdAt,mode:'practice',format:'expanded',
   turnNumber:4,phase:'Combat',status:'playing',players:[],log:[],matchId:'example',version:12};
 const thread={comments:[],nextBefore:null,canReply:true,candidate,recipient:null};
 const sent=[];
 await page.route('**/api/auth/session',route=>route.fulfill({json:{user:{id:'admin',displayName:'Staff',isAdmin:true}}}));
 await page.route('**/api/admin/arena-reports*',route=>{
  const request=route.request(),id=new URL(request.url()).searchParams.get('id');
  if(!id)return route.fulfill({json:{reports:[report],nextBefore:null}});
  if(request.method()==='POST'){
   sent.push(request.postDataJSON());
   thread.candidate=null;thread.recipient=candidate.name;
   thread.comments.push({id:1,author:'Staff',body:sent.at(-1).body,isAdmin:true,createdAt});
  }
  return route.fulfill({json:{report,thread}});
 });
 await issueBoard(page);
 await page.goto('/admin/#arena-reports/3');
 const dialog=page.locator('#arena-details-dialog');
 const send=dialog.getByRole('button',{name:'Send reply'});
 await dialog.getByLabel('Your reply').fill('  Fixed! Please try again.  ');
 await expect(send).toBeDisabled();
 await expect(dialog.getByRole('link',{name:candidate.name})).toHaveAttribute('href','/forums/#member/player-id');
 await dialog.getByRole('checkbox').check();
 await dialog.screenshot({path:testInfo.outputPath('admin-arena-reply.png'),animations:'disabled'});
 await send.click();
 await expect(dialog.locator('.report-thread li')).toContainText('Fixed! Please try again.');
 expect(sent).toEqual([{body:'Fixed! Please try again.',confirmMemberId:candidate.memberId}]);
 await expect(dialog.getByRole('checkbox')).toHaveCount(0);
 await expect(dialog.getByLabel('Your reply')).toHaveValue('');
 const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#download-report').click()]);
 expect(JSON.parse(readFileSync(await download.path(),'utf8'))).toEqual(report);
 await page.locator('#close-report').click();
 await expect(page).toHaveURL(/#list\?category=17$/);
 await expect(page.locator('.report-thread')).toHaveCount(0);
});

test('reporter follows a notification, replies to admins and can return from their report list',async({page},testInfo)=>{
 await page.setViewportSize({width:360,height:800});
 const createdAt=Date.UTC(2026,11,29),report={id:3,comment:'Opponent stayed at level 3.',createdAt,topicId:44,issueStatus:'in_progress'};
 const thread={comments:[{id:1,author:'Admin',isAdmin:true,body:'Fixed <b data-untrusted>today</b>.',createdAt}],
   nextBefore:null,canReply:true,recipient:'Tester',candidate:null};
 const notification={id:11,reason:'report-update',actor:{author:'Admin'},url:'/forums/#game-issues?reports=mine&report=3',topicTitle:'Arena report #3'};
 const sent=[],reads=[];
 await page.route('**/api/auth/session',route=>route.fulfill({json:{user:{id:'player',username:'tester',displayName:'Tester'}}}));
 await page.route('**/api/forum*',route=>{
  if(route.request().method()==='POST')reads.push(route.request().postDataJSON());
  return route.fulfill({json:{notifications:[notification]}});
 });
 await page.route('**/api/arena-reports*',route=>{
  const request=route.request(),id=new URL(request.url()).searchParams.get('id');
  if(!id)return route.fulfill({json:{reports:[report],nextBefore:null}});
  if(request.method()==='POST'){
   sent.push(request.postDataJSON());
   if(sent.length===1)return route.fulfill({status:429,json:{error:'Please try again.'}});
   thread.comments.push({id:2,author:'Tester',isAdmin:false,body:sent.at(-1).body,createdAt});
  }
  return route.fulfill({json:{report,thread}});
 });
 await issueBoard(page,false);
 await page.goto('/account/#notifications');
 await page.getByRole('link',{name:'Admin replied to Arena report #3'}).click();
 await expect(page).toHaveURL(/#list\?category=17$/);
 expect(reads).toEqual([{action:'notificationsRead',ids:[11]}]);
 const reports=page.locator('#arena-details-dialog'),reply=reports.getByLabel('Your reply'),send=reports.getByRole('button',{name:'Send reply'});
 await expect(reports.getByRole('link',{name:/View public issue/})).toHaveAttribute('href','/forums/topic/44');
 await expect(reports).toContainText('In progress');
 await expect(reports.locator('.report-thread li')).toContainText(thread.comments[0].body);
 await expect(page.locator('[data-untrusted],#report-log')).toHaveCount(0);
 await reply.fill('Working now.');
 await send.click();
 await expect(reports).toContainText('Please try again.');
 await expect(reply).toHaveValue('Working now.');
 await send.click();
 await expect(reports.locator('.report-thread li')).toHaveCount(2);
 expect(sent[1]).toEqual({body:'Working now.'});
 await expect(reply).toHaveValue('');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:testInfo.outputPath('player-arena-reply.png'),fullPage:true,animations:'disabled'});
 await reports.getByRole('button',{name:'All reports'}).click();
 await reports.locator('button[data-report-id="3"]').click();
 await expect(reports).toContainText('Working now.');
 await page.evaluate(()=>window.dispatchEvent(new Event('dragon:auth-signed-out')));
 await expect(page.locator('#arena-details-dialog')).toHaveCount(0);
});

test('report conversations page older comments and cannot leak late replies into a guest report',async({page})=>{
 const createdAt=Date.UTC(2026,11,29);
 const reports=[3,2].map(id=>({id,comment:'Report '+id,reporter:id===3?'Tester':'Guest',createdAt,mode:'practice',format:'z',
   turnNumber:4,phase:'Combat',status:'playing',players:[],log:[],matchId:'example',version:12}));
 let pending;
 await page.route('**/api/auth/session',route=>route.fulfill({json:{user:{id:'admin',displayName:'Staff',isAdmin:true}}}));
 await page.route('**/api/admin/arena-reports*',route=>{
  const request=route.request(),q=new URL(request.url()).searchParams;
  if(!q.has('id'))return route.fulfill({json:{reports,nextBefore:null}});
  const report=reports.find(row=>row.id===Number(q.get('id')));
  const thread={comments:[],canReply:report.id===3,recipient:report.id===3?'Tester':null};
  if(report.id===3){
   const older=q.get('before')==='2';
   thread.comments.push({id:older?1:2,author:'Tester',body:older?'First':'Second',createdAt});
   thread.nextBefore=older?null:2;
  }
  if(request.method()==='POST'){pending=route;return;}
  return route.fulfill({json:{report,thread}});
 });
 await issueBoard(page);
 await page.goto('/admin/#arena-reports/3');
 await page.getByRole('button',{name:'Load earlier comments'}).click();
 await expect(page.locator('.report-thread li p')).toHaveText(['First','Second']);
 await page.getByLabel('Your reply').fill('Private reply');
 await page.getByRole('button',{name:'Send reply'}).click();
 await expect.poll(()=>!!pending).toBe(true);
 await page.locator('#close-report').click();
 await page.locator('#report-history').click();
 await page.locator('[data-report-id="2"]').click();
 await expect(page.locator('.thread-audience')).toContainText('Replies are unavailable');
 await pending.fulfill({json:{thread:{comments:[{author:'Staff',body:'Private reply',createdAt}],canReply:true,recipient:'Tester'}}});
 await expect(page.locator('.report-thread textarea')).toBeHidden();
 await expect(page.locator('#arena-details-dialog')).not.toContainText('Private reply');
});

// Both attacks would win if unblocked. The computer cannot see the energy block.
// Keep the real Playtest ticket and memory across the reload.
async function restoreFinalTurn(page) {
  const opposingHand = await page.evaluate(async () => {
    const {act,view} = await import('/game.js');
    const {catalog} = await import('/cards/catalog.js');
    const key = 'score-arena-session-v1', saved = JSON.parse(sessionStorage.getItem(key));
    const game = saved.game, [player, computer] = game.players;
    for (const seat of [0,1]) act(game,seat,{type:'ready'});
    Object.assign(game,{phase:'Combat', turn:1, combatActor:1});
    const card = id => ({...catalog.find(c=>c.id===id), uid:crypto.randomUUID()});
    player.stages = 0;
    player.zones.hand = [card('saiyan-120-nappas-energy-aura')];
    player.zones.deck = [card('saiyan-006-red-lunge-punch')];
    computer.stages = 10;
    computer.zones.hand = [card('saiyan-027-tiens-physical-attack'), card('saiyan-248-gokus-plan')];
    sessionStorage.setItem(key,JSON.stringify(saved));
    return view(game,1).players[0].zones.hand;
  });
  expect(opposingHand).toEqual({count:1});
  await page.reload();
}

for (const online of [true,false]) {
  test(online ? 'a new Playtest uses shared block rates after refresh and reports a declined legal block'
              : 'Playtest still plays locally when the shared history is unavailable', async ({page}) => {
    await page.emulateMedia({reducedMotion:'reduce'});
    // Exercise the real store without seeding a developer's Worker or waiting for ticket age.
    const sql = new DatabaseSync(':memory:');
    const db = database({sql:{exec:(q,...args)=>({toArray:()=>sql.prepare(q).all(...args)})},transactionSync:fn=>fn()});
    arenaLearningSchema(db);
    for (let i=0; i<500; i++) recordMultiplayer(db,{
      physical:1, energy:0, physicalFaced:1, physicalBlocked:1, energyFaced:0, energyBlocked:0
    },'z');
    const starts = [], reports = [];
    let ticket;
    await page.route('**/api/arena-learning/start', route => {
      const body = route.request().postDataJSON();
      starts.push(body);
      if (!online) return route.abort();
      const json = startPractice(db,body.format,0);
      ticket = json.ticket;
      return route.fulfill({json});
    });
    await page.route('**/api/arena-learning/finish', route => {
      reports.push(route.request().postDataJSON());
      return route.fulfill({status:204});
    });
    await page.goto('/arena/');
    await page.locator('#open-practice').click();
    await expect(page.locator('#learn-hand-choices, #arena-learning-note')).toHaveCount(0);
    await page.selectOption('#arena-format','z');
    await page.locator('#practice').click();
    await expect(page.locator('#start-practice-match')).toBeVisible();
    await expect.poll(()=>starts).toEqual([{format:'z'}]);
    if (online) await page.waitForFunction(() => JSON.parse(sessionStorage.getItem('score-arena-session-v1')).game.practiceLearning?.ticket);
    await restoreFinalTurn(page);
    await expect(page.locator('#combat-response-name')).toHaveText(online ? "Goku's Plan" : 'Tien’s Physical Attack');
    if (online) {
      expect(starts).toEqual([{format:'z'}]);
      await page.locator('#choose-defense').click();
      await expect(page.getByRole('button',{name:"Block with Nappa's Energy Aura from Hand",exact:true})).toBeEnabled();
      await page.locator('#defense-close').click();
    }
    await page.locator('#take-hit').click();
    await page.locator('.results-proceed').click();
    await page.locator('[data-results=close]').click();
    expect(reports).toEqual([]);
    await page.locator('[data-return-lobby]').click();
    await expect(page.locator('#lobby')).toBeVisible();
    if (online) {
      const taken = {physical:0, energy:0, physicalFaced:0, physicalBlocked:0, energyFaced:1, energyBlocked:0};
      await expect.poll(()=>reports).toEqual([{ticket,counts:{...taken,battle:'6',choices:taken}}]);
      expect(finishPractice(db,ticket,reports[0].counts,15_000)).toBe(true);
    } else expect(reports).toEqual([]);
    sql.close();
  });
}
