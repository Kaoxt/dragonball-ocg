import {finishFirstPlayer} from './arena-setup-fixture.js';
import {test,expect} from '@playwright/test';
import {newGame,addPlayer,act,view} from '../public/game.js';
import {practiceDeck} from '../public/practice-deck.js';
import {catalog} from '../public/cards/catalog.js';
const card=id=>({...catalog.find(c=>c.id===id),uid:crypto.randomUUID(),stages:0,faceDown:false});
async function clients(browser,baseURL,configure){
 const game=newGame(),sockets=new Map(),errors=[],room='b'.repeat(32);
 addPlayer(game,'a','Alice');addPlayer(game,'b','Bob');
 for(let i=0;i<2;i++)act(game,i,{type:'load',deck:practiceDeck(false)});
 act(game,0,{type:'start'});act(game,0,{type:'ready'});act(game,1,{type:'ready'});finishFirstPlayer(game);configure(game);
 const pages=[await browser.newPage({baseURL,viewport:{width:1120,height:840}}),await browser.newPage({baseURL,viewport:{width:390,height:844}})];
 const broadcast=()=>{for(const [seat,socket] of sockets)socket.send(JSON.stringify({type:'state',seat,game:view(game,seat)}));};
 for(const [seat,page] of pages.entries()){
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/api/room/*/resume',route=>route.fulfill({json:{id:room,seat}}));
  await page.routeWebSocket('**/api/room/*/socket',socket=>{
   sockets.set(seat,socket);socket.onMessage(message=>{
    if(message==='ping'){socket.send('pong');return;}
    try{act(game,seat,JSON.parse(message));broadcast();}catch(error){socket.send(JSON.stringify({type:'error',error:error.message}));}
   });socket.send(JSON.stringify({type:'state',seat,game:view(game,seat)}));
  });await page.goto('/arena/#'+room);await expect(page.locator('#table')).toBeVisible();
 }
 return {game,pages,errors,broadcast,close:()=>Promise.all(pages.map(p=>p.close()))};
}
async function selectVisibleCard(page,name) {
 const list=page.locator('#power-response .arena-power-options');
 const option=list.locator('label').filter({hasText:name});
 // An oversized radio can push the name and image out of the list even
 // though clicking the radio in an automated test still succeeds.
 await expect(option.locator('span')).toBeInViewport({ratio:0.99});
 await expect(option.locator('img')).toBeInViewport({ratio:0.99});
 expect(await list.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 await option.locator('span').click();
 await expect(option.getByRole('radio')).toBeChecked();
 await page.getByRole('button',{name:'Confirm Choice',exact:true}).click();
}
test('Cell Saiyan Mastery resolves in Prepare before showing the defender any draw choices',async({browser,baseURL})=>{
 const run=await clients(browser,baseURL,g=>{
  Object.assign(g,{format:'expanded',phase:'Draw',turn:0});
  for(const p of g.players){
   p.mastery=card('cell-130-saiyan-style-mastery');
   p.zones.deck=Array.from({length:20},()=>card('saiyan-018-saiyan-arm-throw'));
   p.zones.hand=[];
  }
 });
 const [host,guest]=run.pages;
 try {
  await expect(host.locator('#power-response')).toContainText('Card 4');
  await host.locator('.draw-order-actions').getByText('Draw 3').click();
  await expect.poll(()=>run.game.phase).toBe('Planning');
  for(const phase of ['Planning','Power Up','Declare']){
   expect(run.game.phase).toBe(phase);
   act(run.game,0,{type:'turnAction',combat:true,expectedVersion:run.game.version});
  }
  run.broadcast();
  await host.getByRole('button',{name:'Use power',exact:true}).click();
  await expect(guest.locator('#power-response')).toContainText('Before looking');
  for(const page of run.pages){
   await expect(page.locator('.phase-intent')).toHaveText('Prepare');
   await expect(page.locator('.draw-order')).toHaveCount(0);
  }
  await guest.getByRole('button',{name:'Use power',exact:true}).click();
  await expect(guest.locator('.draw-order button')).toHaveCount(6);
  await expect(guest.locator('#power-response')).not.toContainText('Card 4');
  await expect(host.locator('.draw-order')).toHaveCount(0);
  expect(run.game.players[1].zones.hand).toHaveLength(2);
  await guest.locator('.draw-order-actions').getByText('Draw 3').click();
  await expect(host.locator('.phase-intent')).toHaveText('Attack');
  expect(run.game.players[1].zones.hand).toHaveLength(5);
  expect(run.errors).toEqual([]);
 } finally {await run.close();}
});
test('Cell Black private choices survive reconnect without leaking the opposing hand',async({browser,baseURL})=>{
 const run=await clients(browser,baseURL,g=>{g.phase='Combat';g.combatActor=0;g.players[0].mastery=card('cell-129-black-style-mastery');g.players[0].zones.hand=[card('saiyan-006-red-lunge-punch')];g.players[1].zones.hand=[card('cell-001-blue-sliding-dodge'),card('frieza-p9-red-blocking-hand')];});
 const [host,guest]=run.pages;
 try{
  await host.locator('[data-owner="0"][data-zone="mastery"] .card').click();await host.getByRole('button',{name:'Use Mastery Power',exact:true}).click();
  await expect(host.locator('#power-response')).toContainText('Choose a card to discard');
  await selectVisibleCard(host,'Red Lunge Punch');
  await expect(host.locator('#power-response')).toContainText('Waiting for Bob');await expect(host.locator('#power-response input')).toHaveCount(0);
  const wait=host.locator('.mat-controls > #power-response');
  await expect(wait).toBeVisible();
  await expect(wait).toHaveCSS('pointer-events','none');
  await expect(wait).toHaveCSS('background-color','rgb(33, 34, 40)');
  await expect(wait).toHaveCSS('background-image','none');
  await expect(guest.locator('.mat-controls > #power-response')).toHaveCount(0);
  await guest.reload();await expect(guest.locator('#power-response input[type=radio]')).toHaveCount(2);
  await selectVisibleCard(guest,'Red Blocking Hand');
  await expect(guest.locator('#power-response')).toBeHidden();
  expect(run.game.players[1].zones.discard.at(-1).id).toBe('frieza-p9-red-blocking-hand');
  for(const page of run.pages){await expect(page.locator('#power-response')).toBeHidden();await expect(page.locator('[data-owner="0"][data-zone="discard"] .zone-label')).toContainText('1');await expect(page.locator('[data-owner="1"][data-zone="discard"] .zone-label')).toContainText('1');}
  expect(run.game.players[0].zones.hand).toHaveLength(0);expect(run.game.combatActor).toBe(1);expect(run.errors).toEqual([]);
  await guest.screenshot({path:test.info().outputPath('mastery-opponent-choice-mobile.png')});
 }finally{await run.close();}
});
test('East Kai stages, animation, usage limit and Undo reach both clients',async({browser,baseURL})=>{
 const run=await clients(browser,baseURL,g=>{g.phase='Planning';g.players[1].sensei=card('world-games-125-east-kai-sensei');g.players[1].stages=0;});const [host,guest]=run.pages;
 try{
  await guest.locator('[data-inspect-sensei="1"]').click();
  const preview = guest.locator('#card-zoom');
  await expect(preview).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(preview.getByRole('button',{name:'View Sensei Deck',exact:true})).toBeVisible();
  const activate = preview.getByRole('button',{name:'Use Sensei Power',exact:true});
  await expect(activate).toHaveCSS('background-image','linear-gradient(108deg, rgb(230, 19, 56), rgb(189, 9, 45))');
  await expect(activate).toHaveCSS('color','rgb(255, 255, 255)');
  await activate.click();
  for(const page of run.pages)await expect(page.locator('.arena-power-counter')).toContainText('+10 Stages');expect(run.game.players[1].stages).toBe(10);
  await guest.locator('[data-inspect-sensei="1"]').click();await expect(guest.getByRole('button',{name:'Use Sensei Power',exact:true})).toHaveCount(0);
  await guest.getByRole('button',{name:'Close enlarged card',exact:true}).click();act(run.game,1,{type:'undo'});run.broadcast();expect(run.game.players[1].stages).toBe(0);await expect(host.locator('#arena-mastery-layer')).toBeHidden();expect(run.errors).toEqual([]);
 }finally{await run.close();}
});
test('Cell Blue appears in defenses, asks for a cost and applies the block',async({browser,baseURL})=>{
 const run=await clients(browser,baseURL,g=>{g.phase='Combat';g.players[1].mastery=card('cell-126-blue-style-mastery');g.players[1].zones.hand=[card('saiyan-006-red-lunge-punch')];const c=card('saiyan-007-red-reverse-punch');g.players[0].zones.hand=[c];act(g,0,{type:'attack',from:'hand',uid:c.uid});});const guest=run.pages[1];
 try{
  await guest.locator('#choose-defense').click();await guest.getByRole('button',{name:'Blue Style Mastery · Discard to defend',exact:true}).click();await expect(guest.locator('#combat-response')).toBeHidden();
  await guest.locator('#power-response input[type=radio]').check();await guest.getByRole('button',{name:'Confirm Choice',exact:true}).click();await expect(guest.locator('#power-response')).toBeHidden();expect(run.game.lastDamage.life+run.game.lastDamage.stages).toBe(0);expect(run.game.players[1].zones.discard).toHaveLength(1);expect(run.errors).toEqual([]);
 }finally{await run.close();}
});

test('North Kai announces the Sensei and marks only the opposing Mastery until next turn',async({browser,baseURL})=>{
 const run=await clients(browser,baseURL,g=>{
  g.phase='Planning';g.turn=0;
  g.players[0].sensei=card('world-games-140-north-kai-sensei');
  g.players[1].mastery=card('trunks-145-black-style-mastery');
 });
 const [host,guest]=run.pages;
 try {
  await host.locator('[data-inspect-sensei="0"]').click();
  await host.getByRole('button',{name:'Use Sensei Power',exact:true}).click();
  await Promise.all(run.pages.map(async page=>{
   const reveal=page.locator('#arena-play-reveal[data-combat=power][data-power=sensei]');
   const art=reveal.locator('#arena-play-reveal-image');
   await expect(reveal).toBeVisible();
   await expect(reveal).toHaveCSS('pointer-events','none');
   await expect(reveal.locator('#arena-play-reveal-player')).toHaveText('Alice · Sensei Used');
   await expect(reveal.locator('#arena-play-reveal-name')).toHaveText('North Kai Sensei');
   await expect(art).toHaveAttribute('src',run.game.players[0].sensei.image);
   await expect(art).toBeInViewport({ratio:0.99});
   await expect.poll(()=>art.evaluate(img=>{
    const box=img.getBoundingClientRect();
    return Math.max(Math.abs(box.x+box.width/2-innerWidth/2),Math.abs(box.y+box.height/2-innerHeight/2));
   })).toBeLessThan(2);
   await expect(page.locator('#arena-combat-notice')).toBeHidden();
   await expect(page.locator('#board .power-disabled')).toHaveCount(1);
   await expect(page.locator('[data-owner="1"][data-zone=mastery] .power-disabled svg')).toBeVisible();
  }));
  await guest.locator('.shared-playmat').screenshot({path:test.info().outputPath('north-kai-mobile.png')});
  await guest.locator('[data-owner="1"][data-zone=mastery] .card').click();
  await expect(guest.locator('#inspect')).toContainText('rest of this turn');
  await expect(guest.getByRole('button',{name:'Use Mastery Power'})).toHaveCount(0);
  run.game.turnNumber++;run.game.version++;run.broadcast();
  for(const page of run.pages)await expect(page.locator('#board .power-disabled')).toHaveCount(0);
  expect(run.errors).toEqual([]);
 }finally{await run.close();}
});

test('Majin Buu level 5 shows both powers and lets the player choose ten discards on mobile',async({browser,baseURL})=>{
 const run=await clients(browser,baseURL,g=>{
  Object.assign(g,{phase:'Combat',turn:1,combatActor:1,combatId:1,combatSequence:0});
  const p=g.players[1];
  p.mastery=p.sensei=null;
  p.personalities=['194-majin-buu','195-majin-buu-the-rotund','196-majin-buu-pink-people-eater','114-majin-buu','151-majin-buu'].map(id=>card('majin-buu-'+id));
  p.level=5;
  p.zones.discard=Array.from({length:11},()=>card('saiyan-006-red-lunge-punch'));
 });
 const [other,page]=run.pages;
 try{
  const before=run.game.players[1].zones.deck.length;
  await page.locator('.player-field:not(.opponent) [data-zone=mp] .card').click();
  const dialog=page.locator('#card-zoom');
  await expect(dialog.getByRole('button',{name:'Use focused physical attack'})).toBeEnabled();
  const shuffle=dialog.getByRole('button',{name:/Shuffle 10 discarded cards/});
  await expect(shuffle).toBeInViewport({ratio:0.99});
  await shuffle.click();
  const panel=page.locator('#power-response'), choices=panel.getByRole('checkbox');
  await expect(choices).toHaveCount(11);
  await expect(other.locator('#power-response input')).toHaveCount(0);
  const confirm=panel.getByRole('button',{name:'Shuffle',exact:true});
  for(let i=0;i<10;i++)await choices.nth(i).check();
  await expect(confirm).toBeInViewport({ratio:0.99});
  await confirm.click();
  await expect(panel).toBeHidden();
  expect(run.game.players[1].zones.deck).toHaveLength(before+10);
  expect(run.game.players[1].zones.discard).toHaveLength(1);
  expect(run.game.combatActor).toBe(0);
  expect(run.game.pendingAttack).toBeFalsy();
  expect(run.errors).toEqual([]);
 }finally{await run.close();}
});
