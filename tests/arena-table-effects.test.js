import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {newGame,addPlayer,act,view,cardImage} from '../public/game.js';
import {practiceDeck} from '../public/practice-deck.js';
import {cardData,cardRules} from '../public/card-rules.js';
import {isLandscapeCard} from '../public/cards/card-view.js';

const source = fs.readFileSync(new URL('../public/arena-table-effects.js',import.meta.url),'utf8')
  .replace(/^import .*$/gm,'').replaceAll('export function','function');
const card = id => ({...cardData({id}),uid:crypto.randomUUID()});
function client(reduced = false) {
  const slides = [], timers = new Map(), listeners = {};
  const mat = {left:24,top:54,width:760};
  const notice = {hidden:true,dataset:{},style:{setProperty(k,v){this[k]=v;}},
    showPopover(){},hidePopover(){},toggleAttribute(name,value){this[name]=value;},
    animate(frames,options){const a={frames,options,cancel(){this.cancelled=true;}};slides.push(a);return a;}};
  const ui = {notice,player:{},title:{},detail:{},art:{classList:{toggle(){}},removeAttribute(key){delete this[key];}}};
  const document = {getElementById:id=>ui[id.replace('arena-effect-','')],
    querySelector:selector=>selector==='.shared-playmat'?{getBoundingClientRect:()=>mat}:null,
    addEventListener(name,fn){listeners[name]=fn;}};
  const context = vm.createContext({document,innerWidth:900,innerHeight:680,
    cardData,cardRules,isLandscapeCard,matchMedia:()=>({matches:reduced}),CSS:{escape:s=>s},
    resetMasteryEffects(){},syncMasteryEffect(){},animateMasteryEffect(){},
    setTimeout(fn,delay){timers.set(fn,delay);return fn;},clearTimeout(fn){timers.delete(fn);}});
  vm.runInContext(source,context);
  const sync=(game,seat=0)=>context.captureTableEffect(game,seat,null,cardImage);
  return {sync,slides,timers,ui,document,listeners};
}

function expectDocked(ui) {
  assert.equal(ui.notice.hidden,false);
  assert.equal(ui.notice['data-open'],false);
  assert.equal(ui.title.textContent,'');
  assert.equal(ui.player.textContent,'');
  assert.equal(ui.detail.textContent,'');
  assert.equal(ui.art.src,undefined);
}

test('each seat sees one horizontal slide for a Drill, attack and opposing block, colored by actor',()=>{
  const g=newGame();
  for(const [seat,name] of ['Alice','Bob'].entries()){
    addPlayer(g,String(seat),name);
    act(g,seat,{type:'load',deck:practiceDeck()});
  }
  act(g,0,{type:'start'});act(g,0,{type:'ready'});act(g,1,{type:'ready'});
  for(const p of g.players){p.mastery=null;p.sensei=null;}
  const drill=card('frieza-065-red-energy-defense-drill'),attack=card('saiyan-006-red-lunge-punch');
  const block=card('frieza-p9-red-blocking-hand');
  g.players[0].zones.hand=[drill,attack];g.players[1].zones.hand=[block];
  g.turn=0;g.combatActor=0;g.phase='Planning';
  const clients=[client(),client()];
  const send=()=>clients.forEach((c,seat)=>c.sync(view(g,seat),seat)?.present());
  send();
  for(const {ui} of clients) expectDocked(ui);
  act(g,0,{type:'play',uid:drill.uid});send();send();
  for(const [seat,{ui,slides}] of clients.entries()){
    assert.equal(ui.player.textContent,seat?'Alice played':'You played');
    assert.equal(ui.title.textContent,drill.name);
    assert.equal(ui.art.src,cardImage(drill));
    assert.match(ui.detail.textContent,/-1 life card/);
    assert.equal(ui.notice.dataset.side,seat?'opponent':'self');
    assert.equal(ui.notice.style['--notice-x'],'24px');
    assert.equal(slides.length,1);
    assert.equal(slides[0].options.duration,3800);
    const docked='calc(-1 * var(--panel-width)) 0';
    assert.deepEqual(Array.from(slides[0].frames,f=>f.translate),[docked,'0 0','0 0',docked]);
    assert.equal(ui.notice['data-open'],true);
  }
  g.phase='Combat';
  act(g,0,{type:'attack',from:'hand',uid:attack.uid});
  for(const [seat,{sync,ui}] of clients.entries()){
    const next=sync(view(g,seat),seat);
    assert.equal(ui.title.textContent,drill.name,'an attack waits for queued entry powers');
    next.present();
    assert.match(ui.detail.textContent,/Physical attack/);
  }
  act(g,1,{type:'respond',choice:'card',from:'hand',uid:block.uid,attackVersion:g.pendingAttack.version});send();
  for(const [seat,{ui,slides,timers}] of clients.entries()){
    assert.equal(ui.title.textContent,block.name);
    assert.match(ui.detail.textContent,/Stopped Red Lunge Punch/);
    assert.equal(ui.notice.dataset.side,seat?'self':'opponent');
    assert.equal(slides.length,3);
    assert.equal(slides[1].cancelled,true);
    assert.equal(timers.size,1);
  }
  act(g,1,{type:'undo'});send();
  for(const {ui,timers} of clients){expectDocked(ui);assert.equal(timers.size,0);}
});

test('the tab retains the last player color after timeout and leaves with the match',()=>{
  const {sync,ui,timers}=client();
  const c=card('frieza-065-red-energy-defense-drill');
  const g={matchId:'one',version:1,status:'playing',turn:0,players:[{}, {name:'Bob',zones:{drills:[c]}}]};
  sync(g);expectDocked(ui);assert.equal(ui.notice.dataset.side,'self');
  g.lastPlay={owner:1,version:++g.version,uid:c.uid,from:'hand',to:'drills'};
  sync(g);assert.equal(ui.notice['data-open'],true);
  timers.keys().next().value();
  sync({...g,version:3});expectDocked(ui);assert.equal(ui.notice.dataset.side,'opponent');
  sync({...g,version:4,status:'finished'});assert.ok(ui.notice.hidden);
});

test('a Masked, face-down or private card never supplies a title or image, including for its owner',()=>{
  const {sync,slides,ui}=client();
  const c=card('frieza-005-red-energy-disk');
  const g={matchId:'one',version:1,status:'playing',players:[{name:'Alice',zones:{hand:[c]}}]};
  sync(g);
  const play=to=>{g.lastPlay={owner:0,version:++g.version,uid:c.uid,from:'hand',to};sync(g);};
  play('hand');play('combat');
  g.players[0].zones={combat:[c]};c.faceDown=true;play('combat');
  c.faceDown=false;g.pendingAttack={uid:c.uid,masked:true};play('combat');
  assert.equal(slides.length,0);expectDocked(ui);
  delete g.pendingAttack;play('combat');assert.equal(slides.length,1);
  c.faceDown=true;sync({...g,version:g.version+1});expectDocked(ui);
});

test('confirmed powers, batched triggers and non-card effects share one reduced-motion notice',()=>{
  const {sync,slides,ui,timers}=client(true);
  const mastery=card('trunks-144-red-style-mastery');
  const g={matchId:'table',status:'playing',version:1,players:[{name:'Alice',mastery,zones:{}}]};
  sync(g);
  g.lastTableEffect={version:++g.version,owner:0,type:'mastery',sourceType:'mastery',sourceUid:mastery.uid,
    detail:'Used power. +1 anger.'};
  sync(g).present();assert.equal(ui.title.textContent,mastery.name);assert.equal(ui.detail.textContent,'+1 anger.');
  const source=card('frieza-065-red-energy-defense-drill');
  g.lastTriggers={version:++g.version,notices:[{owner:0,source:{id:source.id},sourceName:source.name,detail:'Drew 1 card.'}]};
  g.lastTableEffect={...g.lastTableEffect,version:g.version,triggered:true};
  sync(g).present();assert.equal(ui.title.textContent,source.name);assert.equal(ui.art.src,source.image);
  g.lastTableEffect={version:++g.version,type:'powerUp',owner:0,gain:3};
  sync(g).present();assert.equal(ui.title.textContent,'Power Up');assert.equal(ui.art.hidden,true);
  assert.equal(slides.length,0);assert.equal(timers.size,1);
  timers.keys().next().value();expectDocked(ui);
});

test('reconnect, viewer changes, hidden tabs and new matches do not replay public actions',()=>{
  const {sync,ui,document,listeners,slides}=client();
  const c=card('frieza-065-red-energy-defense-drill');
  const g={matchId:'one',version:6,status:'playing',players:[{name:'Alice',zones:{drills:[c]}}],
    lastPlay:{owner:0,version:6,uid:c.uid,from:'hand',to:'drills'}};
  sync(g);sync(g,1);g.matchId='two';sync(g,1);assert.equal(slides.length,0);
  g.lastPlay.version=++g.version;sync(g,1);assert.equal(slides.length,1);
  document.hidden=true;listeners.visibilitychange();expectDocked(ui);
  g.lastPlay.version=++g.version;sync(g,1);document.hidden=false;sync(g,1);
  assert.equal(slides.length,1);
});
