import {arenaCardBack} from '../public/arena-card-back.js';
import {handCardType} from '../public/arena-hand-types.js';
import {isLandscapeCard,needsLandscapeRotation} from '../public/cards/card-view.js';
import {renderGatefoldDetail} from '../public/cards/gatefold-detail.js';
import {scouterHTML, scouterPosition} from '../public/arena-scouter.js';
import {gtBackers} from '../public/cards/gt-backers.js';
import {catalog} from '../public/cards/catalog.js';
import {cardRules,compileCard} from '../public/card-rules.js';
import {formatError} from '../public/arena-formats.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {newGame, addPlayer, act, view, cardImage} from '../public/game.js';
import {attackPower, cardPlayPlan, defensePower, handAttackRestriction, isHandDefense} from '../public/card-play.js';
import {practiceDeck} from '../public/practice-deck.js';
import {needsSenseiChoice} from '../public/arena-sensei-setup.js';

const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const pileRendering = source.slice(source.indexOf('function cardHTML('), source.indexOf('const playZones='));
// Exercise the production selection, click and drag handlers with real game rules.
const handlers = source.slice(source.indexOf('function getSelected()'), source.indexOf("$('room-form').onsubmit"));
const closeHandler = source.slice(source.indexOf("$('card-zoom').addEventListener('close'"), source.lastIndexOf('startArena();'));
const labels = {deck:'Life Deck',hand:'Hand',combat:'Combat cards',noncombat:'Setups',drills:'Drills',allies:'Allies',dragonballs:'Dragon Balls',location:'Battleground / Location',discard:'Discard',removed:'Banished',senseiDeck:'Sensei Deck',mp:'Main Personality',mastery:'Mastery',sensei:'Sensei'};
function arena() {
  const game = newGame();
  addPlayer(game, 'a', 'You'); addPlayer(game, 'b', 'Opponent');
  act(game, 0, {type:'load',deck:practiceDeck()}); act(game, 1, {type:'load',deck:practiceDeck(true)});
  act(game, 0, {type:'start'}); act(game, 0, {type:'ready'}); act(game, 1, {type:'ready'});
  act(game, 0, {type:'draw',count:3});
  const events = {}, timers = [];
  const node = () => ({open:false, hidden:false, value:'', innerHTML:'', dataset:{}, style:{},
    handlers:{}, replaceChildren(...children){this.children=children;}, append(...children){(this.children||=[]).push(...children);}, getAttribute(name) {return this[name] ?? null;},
    addEventListener(type, fn) {this.handlers[type] = fn;},
    showModal() {this.open = true;}, close() {this.open = false; this.handlers.close?.();},
    getBoundingClientRect:()=>({left:100,top:100,right:300,bottom:300,width:200,height:200}),
    classList:{toggle(name,value){this[name]=value;},add(){},remove(){}}, setAttribute(){}, removeAttribute(){}, remove(){}, cloneNode:() => node()});
  const ids = ['hand','card-zoom','card-zoom-image','card-zoom-art','card-zoom-placeholder','mp-previous','mp-next','arena-gatefold','inspect','pile-dialog','pile-title','pile-cards','pile-help','destination','arena-play-target','play-target-damage','power-response'];
  const elements = Object.fromEntries(ids.map(id => [id, node()]));
  elements['arena-play-target'].hidden=true;
  elements['pile-dialog'].querySelector = () => elements['pile-help'];
  const document = {documentElement:{dataset:{}},createElement:node,addEventListener:(type, handler) => {events[type] = handler;},querySelectorAll:() => [],body:{append(){}},elementFromPoint:() => null};
  const context = vm.createContext({arenaCardBack:()=>arenaCardBack(document.documentElement.dataset.cardView),isLandscapeCard,renderGatefoldDetail,selected:null, openPile:null, seat:0, game:view(game,0), labels, scouterHTML, cardImage, cardPlayPlan, attackPower, defensePower, handAttackRestriction, needsSenseiChoice,
    isHandDefense, handCardType, ResizeObserver: class {observe() {}}, powerChoices:{discardId:()=>null},
    $:id => elements[id], esc:value => String(value ?? '').replaceAll('<','&lt;'), document,
    innerWidth:900, innerHeight:900, setTimeout:fn => timers.push(fn), requestAnimationFrame(){}, window:{scrollBy(){},addEventListener:(type,handler)=>{events['window:'+type]=handler;}},
    send(action) {act(game, context.seat, action);context.game = view(game,context.seat);vm.runInContext('renderInspector()',context);}
  });
  vm.runInContext(pileRendering + '\n' + handlers + '\n' + closeHandler, context);
  const click = (selector, dataset = {}) => {
    const target = {...node(), dataset, closest:query => query === selector ? target : null};
    events.click({target, preventDefault(){}});
  };
  return {game, context, elements, events, timers, node, click,
    refresh() {context.game = view(game,context.seat);vm.runInContext('renderInspector()',context);},
    tap(zone, card, owner = 0) {click('[data-card]', {card:`${owner}:${zone}:${card.uid}`});}
  };
}

test('every Original Template printing uses the same Arena rules as its V3 card ID', () => {
  const registry=JSON.parse(readFileSync(new URL('../tools/deployment/original-template.json',import.meta.url)));
  const byId=new Map(catalog.map(c=>[c.id,c]));
  assert.ok(registry.cards.length);
  for(const {id} of registry.cards){
    const v3=byId.get(id);
    assert.ok(v3,id);
    // Simulate an imported snapshot whose printed wording differs from the catalog.
    const original={id,image:'/assets/cards/restored/original-template-'+id+'.webp',rules:'Alternate printed wording.'};
    assert.ok(cardRules(v3),id);
    assert.equal(cardRules(original),cardRules(v3),id);
    assert.deepEqual(compileCard(original),compileCard(v3),id);
    assert.deepEqual(cardPlayPlan(original),cardPlayPlan(v3),id);
    for(const zone of ['hand','mp','allies'])assert.deepEqual(attackPower(original,zone),attackPower(v3,zone),id);
    for(const type of ['physical','energy'])assert.deepEqual(defensePower(original,'hand',{type}),defensePower(v3,'hand',{type}),id);
    for(const format of ['expanded','z','gt'])assert.equal(formatError(original,format),formatError(v3,format),id);
  }
});

test('different wording on the two sides of a match leaves costs, damage and defense timing unchanged',()=>{
  const base=arena().game;
  function play(classic,block){
    const g=structuredClone(base),[p,q]=g.players;
    g.turn=g.combatActor=0;g.phase='Combat';g.combatId=1;g.combatSequence=0;
    p.mastery=q.mastery=p.sensei=q.sensei=null;
    p.stages=7;q.anger=2;
    q.zones.deck=Array.from({length:12},(_,i)=>({id:'saiyan-006-red-lunge-punch',uid:'life-'+i}));
    const attack='frieza-005-red-energy-disk',defense='saiyan-100-vegetas-suprise-defense';
    const printing=(id,original,wording)=>original
      ? {id,image:'/assets/cards/restored/original-template-'+id+'.webp',rules:wording}
      : catalog.find(c=>c.id===id);
    p.zones.hand=[{...printing(attack,classic,'Energy attack. Costs 3 power stages. Does 6 life cards of damage.'),uid:'attack'}];
    q.zones.hand=[{...printing(defense,!classic,'Stops a physical or energy attack. Remove from the game after use.'),uid:'defense'}];
    act(g,0,{type:'play',uid:'attack'});
    assert.equal(g.pendingAttack.type,'energy');
    assert.equal(p.stages,4);
    assert.equal(q.anger,1);
    assert.equal(view(g,1).pendingAttack.damageEstimate.life,6);
    const response=block?{choice:'card',from:'hand',uid:'defense'}:{choice:'take'};
    act(g,1,{type:'respond',attackVersion:g.pendingAttack.version,...response});
    assert.equal(g.lastDamage.life,block?0:6);
    assert.equal(q.zones.removed.some(c=>c.id===defense),block);
    return [p.stages,q.anger,q.zones.deck.length,p.zones.discard.at(-1)?.id,g.combatActor];
  }
  for(const block of [true,false])assert.deepEqual(play(true,block),play(false,block));
});

test('one tap immediately opens enlarged hand, Sensei, Mastery and current MP cards', () => {
  const a = arena(), p = a.game.players[0];
  for (const [zone, card] of [['hand',p.zones.hand[0]],['sensei',p.sensei],['mastery',p.mastery],['mp',p.personalities[0]]]) {
    a.tap(zone,card);
    assert.equal(a.elements['card-zoom'].open,true);
    assert.equal(a.elements['pile-dialog'].open,false);
    assert.equal(a.elements['card-zoom-image'].alt,card.name);
    assert.ok(a.elements['card-zoom-image'].src);
    assert.doesNotMatch(a.elements.inspect.innerHTML,/Enlarge card|preview-image/);
    assert.equal(a.timers.length,0,'no double-tap waiting period');
    a.elements['card-zoom'].close(); assert.equal(a.context.selected,null);
  }
});

test('Setups keep manual actions and moving a card closes its old selection', () => {
  const a = arena(), card = a.game.players[0].zones.hand[0];
  card.id = 'frieza-013-empowerment';
  a.refresh();
  a.tap('hand',card); assert.match(a.elements.inspect.innerHTML,/id="move-selected"/);
  a.elements.destination.value = 'combat'; a.click('#move-selected');
  assert.ok(a.game.players[0].zones.combat.some(c => c.uid === card.uid));
  assert.equal(a.elements['card-zoom'].open,false); assert.equal(a.context.selected,null);
  a.tap('combat',card); a.click('[data-card-action]',{cardAction:'rest'});
  assert.equal(a.game.players[0].zones.combat[0].rested,true);
  assert.equal(a.elements['card-zoom'].open,true); assert.match(a.elements.inspect.innerHTML,/Mark Unused/);
  a.click('[data-card-action]',{cardAction:'flip'});
  assert.equal(a.game.players[0].zones.combat[0].faceDown,true);
  assert.equal(a.elements['card-zoom-image'].alt,card.name,'owner retains access to own card');
});

test('blocks open like attacks and only offer a response against an eligible attack', () => {
  const a = arena(), [p, q] = a.game.players;
  const block = p.zones.hand[0];
  block.id = 'frieza-p9-red-blocking-hand';
  a.refresh(); a.tap('hand', block);
  assert.equal(a.elements['card-zoom'].classList['table-card-preview'], true);
  assert.equal(a.elements.inspect.hidden, true);
  assert.equal(a.elements.inspect.innerHTML, '');
  a.game.phase = 'Combat';
  a.game.turn = a.game.combatActor = 1;
  const attack = {id:'saiyan-006-red-lunge-punch',uid:'attack',name:'Red Lunge Punch'};
  q.zones.hand = [attack];
  act(a.game,1,{type:'attack',from:'hand',uid:attack.uid});
  a.refresh();
  assert.equal(a.elements['card-zoom'].classList['table-card-preview'], true);
  assert.equal(a.elements.inspect.hidden, false);
  assert.match(a.elements.inspect.innerHTML,/Block with this card/);
  assert.doesNotMatch(a.elements.inspect.innerHTML,/Move Card|Play card|inspect-meta|inspect-name/);
  assert.ok(a.game.pendingAttack,'viewing the card does not submit a defense');
});

test('a Setup in the discard step is read-only even if it normally has Play and Move actions', () => {
  const a = arena(), card = a.game.players[0].zones.hand[0];
  card.id = 'frieza-013-empowerment';
  a.context.powerChoices.discardId = () => 'discard';
  a.refresh(); a.tap('hand',card);
  assert.equal(a.elements['card-zoom'].classList['table-card-preview'], true);
  assert.equal(a.elements.inspect.hidden, true);
  assert.equal(a.elements.inspect.innerHTML,'');
});

test('hand attacks only show damage while a live forecast is available', () => {
  const a = arena(), card = a.game.players[0].zones.hand[0];
  card.id = 'frieza-005-red-energy-disk';
  a.refresh(); a.tap('hand', card);
  assert.equal(a.elements['card-zoom'].classList['table-card-preview'], true);
  assert.equal(a.elements.inspect.hidden, true);
  assert.equal(a.elements.inspect.innerHTML, '');
  a.game.phase = 'Combat';
  a.game.turn = a.game.combatActor = 0;
  a.refresh();
  assert.equal(a.elements.inspect.hidden, false);
  assert.match(a.elements.inspect.innerHTML, /If unblocked · 7 life cards/);
  assert.doesNotMatch(a.elements.inspect.innerHTML, /button|select|inspect-meta|inspect-name/);
  assert.ok(!a.game.pendingAttack);
  a.game.combatActor = 1;
  a.refresh();
  assert.equal(a.elements.inspect.hidden, true);
  assert.equal(a.elements.inspect.innerHTML, '');
});

test('automatic Mastery and passive Sensei previews offer only relevant controls', () => {
  const a = arena(), p = a.game.players[0];
  p.mastery.id = 'trunks-147-namekian-style-mastery';
  a.game.phase = 'Combat';
  a.game.combatActor = 0;
  a.game.combatStarted = false;
  a.refresh();
  a.tap('mastery', p.mastery);
  assert.equal(a.elements.inspect.hidden, true, 'Combat entry uses the automatic prompt');
  for (const owner of [0, 1]) {
    a.tap('sensei', a.game.players[owner].sensei, owner);
    assert.equal(a.elements.inspect.hidden, false);
    assert.match(a.elements.inspect.innerHTML, /View Sensei Deck/);
    assert.doesNotMatch(a.elements.inspect.innerHTML, /data-card-action|inspect-name|mastery-power-note/);
  }
});

test('opponent face-down cards show only a back and never expose private details or controls', () => {
  const a = arena(), card = a.game.players[0].zones.hand[0];
  act(a.game,0,{type:'move',from:'hand',uid:card.uid,to:'combat'});
  act(a.game,0,{type:'flip',from:'combat',uid:card.uid});
  a.context.seat = 1; a.refresh(); a.tap('combat',card,0);
  assert.equal(a.elements['card-zoom'].open,true);
  assert.equal(a.elements['card-zoom-image'].src,'/assets/dragon-ball-online-card-back.webp?v=burnt-red-1');
  a.context.document.documentElement.dataset.cardView = 'classic';
  a.refresh();
  assert.equal(a.elements['card-zoom-image'].src,'/assets/score-dbz-shenron-r02.webp');
  assert.equal(a.elements['card-zoom-image'].alt,'Face-down card');
  assert.ok(!a.elements.inspect.innerHTML.includes(card.name));
  assert.ok(!a.elements.inspect.innerHTML.includes(card.id));
  assert.doesNotMatch(a.elements.inspect.innerHTML,/id="destination"|data-card-action|move-selected/);
});

test('all MP levels remain reachable and selecting another level previews the correct artwork', () => {
  const a = arena(), p = a.game.players[0];
  a.tap('mp',p.personalities[0]); a.click('#view-mp-levels');
  assert.equal(a.elements['card-zoom'].open,false); assert.equal(a.elements['pile-dialog'].open,true);
  a.click('[data-mp-preview]',{mpPreview:'0:2'});
  assert.equal(a.elements['pile-dialog'].open,false); assert.equal(a.elements['card-zoom'].open,true);
  assert.equal(a.elements['card-zoom-image'].src,cardImage(p.personalities[2]));
  assert.match(a.elements['card-zoom'].ariaLabel,/Level 3/);
  assert.doesNotMatch(a.elements.inspect.innerHTML,/inspect-name|inspect-meta/);
  assert.match(a.elements.inspect.innerHTML,/View All Levels/);
  assert.equal(p.level,1,'inspecting another level never changes gameplay');
});

test('an open preview closes when its card becomes unavailable and missing artwork stays readable', () => {
  const a = arena(), p = a.game.players[0], card = p.zones.hand[0];
  card.id = 'custom'; card.name = 'Custom card'; card.image = '';
  a.refresh(); a.tap('hand',card);
  assert.equal(a.elements['card-zoom-placeholder'].hidden,false);
  assert.equal(a.elements['card-zoom-art'].hidden,true);
  assert.match(a.elements.inspect.innerHTML,/Custom card/);
  a.context.selected = '0:hand:missing'; a.refresh();
  assert.equal(a.elements['card-zoom'].open,false); assert.equal(a.context.selected,null);
});

test('dragging still suppresses the following click instead of opening a preview', () => {
  const a = arena(), card = a.game.players[0].zones.hand[0];
  const target = {...a.node(),dataset:{card:`0:hand:${card.uid}`}};
  target.closest = selector => selector === '[data-movable]' ? target : null;
  a.events.pointerdown({target,button:0,pointerId:1,clientX:50,clientY:50});
  a.events.pointermove({pointerId:1,clientX:50,clientY:450,preventDefault(){}});
  a.events.pointerup({pointerId:1,clientX:50,clientY:450});
  a.tap('hand',card); assert.equal(a.elements['card-zoom'].open,false);
  a.timers.forEach(fn => fn()); a.tap('hand',card); assert.equal(a.elements['card-zoom'].open,true);
});

test('Sensei Deck opens its Sensei first and every owned deck card with working previews', () => {
  const a = arena(), p = a.game.players[0];
  p.zones.senseiDeck = [{uid:'side-a',id:'side-a',name:'First side card'}, {uid:'side-b',id:'side-b',name:'Second side card'}];
  a.refresh(); a.click('[data-pile]', {pile:'0:senseiDeck'});
  assert.equal(a.elements['pile-dialog'].open,true);
  assert.equal(a.elements['pile-title'].textContent,'Your Sensei Deck · 2');
  const html = a.elements['pile-cards'].innerHTML;
  assert.ok(html.indexOf(`0:sensei:${p.sensei.uid}`) < html.indexOf('0:senseiDeck:side-b'));
  assert.match(html,/First side card/); assert.match(html,/Second side card/);
  assert.doesNotMatch(html,/data-movable/);
  a.tap('sensei',p.sensei);
  assert.equal(a.elements['card-zoom'].open,true); assert.equal(a.elements['pile-dialog'].open,false);
  assert.equal(a.elements['card-zoom-image'].alt,p.sensei.name);
  a.elements['card-zoom'].close();
  a.click('[data-pile]', {pile:'0:senseiDeck'}); a.tap('senseiDeck',p.zones.senseiDeck[0]);
  assert.match(a.elements.inspect.innerHTML,/First side card/);
  a.elements.destination.value = 'hand'; a.click('#move-selected');
  assert.equal(p.zones.senseiDeck.length,1);
  assert.ok(p.zones.hand.some(c=>c.name==='First side card'));
});

test('opponent Sensei Deck reveals its public Sensei and count without private cards', () => {
  const a = arena(), p = a.game.players[1];
  p.zones.senseiDeck = [{uid:'private-side',id:'secret-id',name:'Secret Sensei card',image:'https://example.com/private.webp'}];
  a.refresh(); a.click('[data-pile]', {pile:'1:senseiDeck'});
  assert.equal(a.elements['pile-dialog'].open,true);
  assert.match(a.elements['pile-title'].textContent,/Sensei Deck · 1/);
  assert.match(a.elements['pile-help'].textContent,/1 Sensei Deck card is hidden/);
  assert.ok(a.elements['pile-cards'].innerHTML.includes(p.sensei.name));
  assert.doesNotMatch(a.elements['pile-cards'].innerHTML,/Secret Sensei card|secret-id|private-side|private.webp/);
  const dock = vm.runInContext('zoneHTML(game.players[1],1,"senseiDeck")',a.context);
  assert.match(dock,/data-inspect-sensei="1"/);
  assert.doesNotMatch(dock,/Secret Sensei card|secret-id|private-side|private.webp/);
});

test('empty Sensei Deck still opens its Sensei and works when no Sensei is loaded', () => {
  const a = arena(), p = a.game.players[0];
  a.click('[data-pile]', {pile:'0:senseiDeck'});
  assert.ok(a.elements['pile-cards'].innerHTML.includes(p.sensei.name));
  assert.match(a.elements['pile-cards'].innerHTML,/No cards in this Sensei Deck/);
  p.sensei = null; a.refresh(); a.click('[data-pile]', {pile:'0:senseiDeck'});
  assert.match(a.elements['pile-cards'].innerHTML,/No cards in this Sensei Deck/);
  assert.doesNotMatch(a.elements['pile-cards'].innerHTML,/data-card=/);
});

test('compact play rows resize without collisions, clipped cards or altered game positions', () => {
  const layout = source.slice(source.indexOf('function layoutPlayedCards()'), source.indexOf("window.addEventListener('resize'"));
  for (const [width, cardWidth] of [[240,35],[304,47],[720,88]]) {
    for (const count of [0,1,3,12,25]) {
      const cards = Array.from({length:count},(_,i)=>({dataset:{card:`0:combat:card-${i}`},style:{}}));
      const gameCards = cards.map((_,i)=>({uid:`card-${i}`,position:{x:0.5,y:0.5}}));
      const original = structuredClone(gameCards);
      const dock = {offsetWidth:width-40,columnGap:'12px',querySelector:()=>({width:cardWidth+'px'})};
      const table = {clientWidth:width,style:{},dataset:{},querySelectorAll:()=>cards,parentElement:{querySelector:()=>dock},closest:()=>null};
      const context = vm.createContext({getComputedStyle:el=>el,document:{querySelectorAll:()=>[table]},game:{players:[{zones:{combat:gameCards}}]}});
      vm.runInContext(layout+'\nlayoutPlayedCards();',context);
      const positions = new Set();
      for (const card of cards) {
        const x=parseFloat(card.style.left),y=parseFloat(card.style.top),w=parseFloat(card.style.width),h=parseFloat(card.style.height);
        assert.equal(w,cardWidth,'played card follows the starting card size');
        assert.ok(x>=0 && x+w<=width && y>=0 && y+h<=parseFloat(table.style.height),'card remains inside its mat');
        assert.ok(x+(w-h)/2>=0 && x+(w+h)/2<=width,'sideways card remains inside its column');
        positions.add(`${x}:${y}`);
      }
      assert.equal(positions.size,count,'every card has its own position');
      assert.deepEqual(gameCards,original,'layout never rewrites saved game positions');
      if(count<=1)assert.ok(parseFloat(table.style.height)<=cardWidth*1.4+12,'one compact open row above the dock');
      if(count===25)assert.ok(parseFloat(table.style.height)>114,'additional cards remain visible');
    }
  }
});


test('Play and Use actions are reachable from the card preview and route without a destination selection', () => {
  const a = arena(), p = a.game.players[0];
  const card = p.zones.deck.find(c=>c.id === 'frieza-013-empowerment') || p.zones.hand.find(c=>c.id === 'frieza-013-empowerment');
  p.zones.deck = p.zones.deck.filter(c=>c.uid!==card.uid);
  if (!p.zones.hand.includes(card)) p.zones.hand.push(card);
  a.refresh(); a.tap('hand',card);
  assert.match(a.elements.inspect.innerHTML,/data-card-action="play"/);
  assert.match(a.elements.inspect.innerHTML,/Moves to Setups/);
  a.click('[data-card-action]',{cardAction:'play'});
  assert.ok(p.zones.noncombat.some(c=>c.uid===card.uid));
  assert.equal(a.elements['card-zoom'].open,false);
  a.game.phase='Combat';a.refresh();a.tap('noncombat',card); assert.match(a.elements.inspect.innerHTML,/Use Setup/);
  a.click('[data-card-action]',{cardAction:'usePower',powerKey:'card',previousUse:'0'});
  assert.ok(p.zones.removed.some(c=>c.uid===card.uid));
});

test('dropping a hand card inside the play square uses its card type', () => {
  const a = arena(), p = a.game.players[0];
  const card = p.zones.deck.find(c=>c.id==='android-008-gravity-chamber') || p.zones.hand.find(c=>c.id==='android-008-gravity-chamber');
  p.zones.deck=p.zones.deck.filter(c=>c.uid!==card.uid);
  if(!p.zones.hand.includes(card))p.zones.hand.push(card);
  a.refresh();a.context.playZones=['combat','noncombat','drills','allies','dragonballs','location'];
  const table={dataset:{owner:'0',zone:'combat',cardWidth:'70',cardHeight:'98'},getBoundingClientRect:()=>({left:0,top:0,width:300,height:150})};
  a.context.document.elementFromPoint=()=>({closest:selector=>['[data-table]','[data-zone]'].includes(selector)?table:null});
  const target={...a.node(),dataset:{card:`0:hand:${card.uid}`}};
  target.closest=selector=>selector==='[data-movable]'?target:null;
  a.events.pointerdown({target,button:0,pointerId:1,clientX:20,clientY:200});
  a.events.pointermove({pointerId:1,clientX:200,clientY:200,preventDefault(){}});
  a.events.pointerup({pointerId:1,clientX:200,clientY:200});
  assert.ok(p.zones.location.some(c=>c.uid===card.uid));
  assert.equal(p.zones.combat.length,0);
});


function dragHand(a, pointerId=1) {
  const card=a.game.players[0].zones.hand[0];
  const target={...a.node(),dataset:{card:`0:hand:${card.uid}`}};
  target.closest=selector=>selector==='[data-movable]'?target:null;
  a.events.pointerdown({target,button:0,pointerId,clientX:50,clientY:450});
  return card;
}

test('the play square appears only after a drag, highlights inside, and cancels outside', () => {
  const a=arena(),card=dragHand(a),square=a.elements['arena-play-target'];
  a.events.pointermove({pointerId:1,clientX:52,clientY:450,preventDefault(){}});
  assert.equal(square.hidden,true,'a tap never opens the square');
  a.events.pointermove({pointerId:1,clientX:50,clientY:420,preventDefault(){}});
  assert.equal(square.hidden,false);assert.equal(square.classList['is-ready'],false);
  a.events.pointermove({pointerId:1,clientX:200,clientY:200,preventDefault(){}});
  assert.equal(square.classList['is-ready'],true);
  a.events.pointerup({pointerId:2,clientX:200,clientY:200});
  assert.equal(square.hidden,false,'a second finger does not release the card');
  a.events.pointerup({pointerId:1,clientX:50,clientY:420});
  assert.equal(square.hidden,true);assert.ok(a.game.players[0].zones.hand.some(c=>c.uid===card.uid));
  assert.equal(a.game.lastPlay,undefined);
});

test('Escape, touch cancellation, resize, and focus loss remove the play square without playing', () => {
  for(const cancel of [a=>a.events.keydown({key:'Escape',preventDefault(){}}),a=>a.events.pointercancel({pointerId:1}),a=>a.events['window:resize'](),a=>a.events['window:blur']()]){
    const a=arena(),card=dragHand(a);
    a.events.pointermove({pointerId:1,clientX:200,clientY:200,preventDefault(){}});
    cancel(a);a.events.pointerup({pointerId:1,clientX:200,clientY:200});
    assert.equal(a.elements['arena-play-target'].hidden,true);
    assert.ok(a.game.players[0].zones.hand.some(c=>c.uid===card.uid));
    assert.equal(a.game.lastPlay,undefined);
  }
});

test('opponent cards and setup do not show an automatic play square', () => {
  const a=arena();a.context.game.status='setup';dragHand(a);
  a.events.pointermove({pointerId:1,clientX:200,clientY:200,preventDefault(){}});
  assert.equal(a.elements['arena-play-target'].hidden,true);
  a.events.pointercancel({pointerId:1});
  a.context.game.status='playing';
  const target={...a.node(),dataset:{card:'1:hand:opponent-card'}};
  target.closest=selector=>selector==='[data-movable]'?target:null;
  a.events.pointerdown({target,button:0,pointerId:1,clientX:50,clientY:450});
  a.events.pointermove({pointerId:1,clientX:200,clientY:200,preventDefault(){}});
  assert.equal(a.elements['arena-play-target'].hidden,true);
});


test('scouter tracks the printed row, including repeated values and longer GT charts', () => {
  for (const [id,max] of [['saiyan-179-goku-lvl-1-ht',10],['super-17-080-maron',16]]) {
    const c={id},low=scouterPosition(c,0),high=scouterPosition(c,max);
    assert.equal(low.value,0);assert.ok(low.top>high.top);assert.ok(high.top>9&&low.top<60);
    assert.match(scouterHTML(c,max),new RegExp('Scouter: '+max+' stages'));
    assert.equal(scouterPosition(c,max+1),null);
  }
  assert.notEqual(scouterPosition({id:'super-17-080-maron'},1).top,scouterPosition({id:'super-17-080-maron'},2).top);
  assert.equal(scouterHTML({id:'unknown-import'},5),'');
});


test('both seats retain private hand descriptions without type icons, including saved cards with just an ID', () => {
  const a = arena();
  const types = new Map([
    ['Physical Combat','physical'], ['Energy Combat','energy'], ['Event','event'],
    ['Setup','setup'], ['Drill','drill'], ['Dragon Ball','dragonball'],
    ['Main Personality','ally'], ['Location','field'], ['Battleground','field']
  ]);
  for (const {id,type} of catalog) {
    assert.equal(handCardType({id})?.category, types.get(type), id);
  }
  for (const seat of [0,1]) {
    a.context.seat = seat;
    for (const [type,category] of types) {
      const {id,name} = catalog.find(c => c.type === type);
      a.context.c = {id,name,uid:'sample'};
      const markup = vm.runInContext("cardHTML(c,seat,'hand')",a.context);
      assert.doesNotMatch(markup,/hand-type|data-category=|<svg/);
      assert.ok(markup.includes('aria-description="' + (category === 'ally' ? 'Ally' : type) + '"'));
      assert.doesNotMatch(vm.runInContext("cardHTML(c,1-seat,'hand')",a.context),/hand-type|aria-description=/);
      assert.doesNotMatch(vm.runInContext("cardHTML(c,seat,'discard')",a.context),/hand-type|aria-description=/);
    }
  }
});

test('Battlegrounds and Locations fill the hand, discard and banished slots and stay wide in play', () => {
  const a = arena();
  for (const id of ['android-008-gravity-chamber', 'cell-pr2-cells-arena', 'fusion-061-majin-buus-stomach']) {
    a.context.c = {uid:'wide',id,name:'Wide card'};
    const hand = vm.runInContext("cardHTML(c,0,'hand')",a.context);
    assert.match(hand,/data-orientation="sideways"/);
    assert.match(hand,/aria-description="(Battleground|Location)"/);
    for (const zone of ['discard','removed']) {
      for (const owner of [0,1]) {
        const markup = vm.runInContext(`cardHTML(c,${owner},'${zone}')`,a.context);
        assert.match(markup,/data-orientation="sideways"/);
        assert.doesNotMatch(markup,/aria-description=/);
        const pile = vm.runInContext(`zoneHTML({zones:{${zone}:[c]}},${owner},'${zone}')`,a.context);
        assert.match(pile,/data-orientation="sideways"/);
        assert.doesNotMatch(pile,/arena-landscape-thumb/);
      }
    }
    for (const [zone,onMat] of [['location',true],['senseiDeck',false],['deck',false]]) {
      const markup = vm.runInContext(`cardHTML(c,0,'${zone}',${onMat})`,a.context);
      assert.match(markup,/data-orientation="landscape"/);
      assert.doesNotMatch(markup,/sideways|hand-type/);
    }
    a.context.c.faceDown = true;
    const hidden = vm.runInContext("cardHTML(c,1,'discard')",a.context);
    assert.doesNotMatch(hidden,/data-orientation|<img|Wide card/);
    assert.doesNotMatch(vm.runInContext("zoneHTML({zones:{removed:[c]}},1,'removed')",a.context),/data-orientation|arena-landscape-thumb|Wide card/);
  }
  a.context.c = {uid:'regular',id:'frieza-013-empowerment',name:'Regular card'};
  assert.doesNotMatch(vm.runInContext("cardHTML(c,0,'hand')",a.context),/data-orientation/);
  assert.doesNotMatch(vm.runInContext("cardHTML(c,0,'location',true)",a.context),/data-orientation/,
    'a portrait manually dropped into a location area stays upright');
});

test('only the two sideways Movie 7 Score drills rotate in Arena',()=>{
  const a=arena();
  for(const id of ['movie7-m11-goku-s-defensive-drill','movie7-m24-trunks-swordplay-drill']){
    a.context.c={uid:'drill',id,name:'Movie 7 Drill'};
    for(const restored of [false,true]){
      const image='/assets/cards/'+(restored?'restored/':'')+id+'.webp?v=test';
      a.context.cardImage=()=>image;
      for(const [zone,onMat] of [['drills',true],['hand',false],['discard',false]]){
        const html=vm.runInContext(`cardHTML(c,0,'${zone}',${onMat})`,a.context);
        assert.equal(html.includes('data-orientation="landscape"'),restored);
      }
      assert.equal(needsLandscapeRotation(image),restored);
      assert.equal(needsLandscapeRotation(image.replace(id,'downloads/'+id)),restored);
      assert.equal(needsLandscapeRotation('https://example.org'+image),false);
    }
  }
  assert.equal(needsLandscapeRotation('/assets/cards/restored/movie7-m12-blue-android-15-s-energy-ball.webp'),false);
});

test('Score scouters follow the displayed print, including Hi-Tech and irregularly spaced rows', () => {
  // Independent measurements in 1060 × 1484 display artwork coordinates.
  for (const [id, max, centers] of [
    ['saiyan-158-goku', 10, [190,690,1190]],
    ['saiyan-179-goku-lvl-1-ht', 10, [172,687,1203]],
    ['frieza-037-jeice', 10, [190,691,1193]],
    ['frieza-125-super-saiyan-goku', 10, [184,682,1180]],
    ['trunks-191-frieza-the-master', 10, [180,680,1180]],
    ['android-114-android-16', 10, [187,686,1195]],
    ['cell-161-goku-the-hero', 10, [176,684,1208]],
    ['cell-162-goku-the-saiyan', 11, [172,662,1246]],
    ['cell-090-android-19', 12, [174,712,1249]],
    ['cell-192-gohan-super-saiyan', 11, [164,652,1236]],
    ['babidi-047-majin-vegeta', 10, [176,695,1213]],
    ['babidi-122-majin-vegeta', 11, [176,649,1215]],
    ['movie7-m16-super-saiyan-goku', 10, [182,698,1214]]
  ]) {
    const card = {id, image:'/assets/cards/restored/' + id + '.webp'};
    for (const [i,stage] of [max, Math.ceil(max / 2), 0].entries()) {
      const row = scouterPosition(card,stage);
      assert.ok(Math.abs(row.top * 14.84 - centers[i]) < 3, id + ' stage ' + stage);
      assert.equal(row.value,scouterPosition({id},stage).value);
    }
  }
  const id = 'saiyan-158-goku';
  const restored = scouterPosition({id, image:'/assets/cards/restored/downloads/' + id + '.webp?v=test'}, 10);
  assert.ok(Math.abs(restored.left * 10.6 - 785) < 3);
  assert.ok(Math.abs((restored.left+restored.width) * 10.6 - 1002) < 3);
  assert.ok(restored.height * 14.84 > 75 && restored.height * 14.84 < 89);
  assert.deepEqual(scouterPosition({image:'/assets/cards/classic/' + id + '.webp'}, 10), restored);
});

test('Buu and Movie 8 scouters follow upright Score artwork only when that print is displayed', () => {
  const movie = 'movie-8-broly-the-legendary-super-saiyan-';
  // Measured left edge and numeral centers at 10, 5 and 0 stages.
  for (const [id, left, centers] of [
    ['majin-buu-041-bee', 770, [173,568,965]],
    ['majin-buu-154-gotenks', 770, [184,577,971]],
    ['majin-buu-162-gohan', 770, [171,567,964]],
    ['majin-buu-166-kid-trunks', 764, [185,574,963]],
    ['majin-buu-192-majin-vegeta', 765, [195,587,976]],
    ['majin-buu-p5-kid-trunks-the-fighter', 764, [184,574,962]],
    ['fusion-saga-previews-06-gohan-mystic', 777, [171,566,963]],
    [movie + '001-broly', 767, [256,643,1033]],
    [movie + '002-broly-the-enraged-saiyan', 765, [214,601,990]],
    [movie + '004-broly-the-legendary-saiyan', 765, [185,575,966]],
    [movie + '027-master-roshi', 770, [174,561,952]],
    ['majin-buu-160-goku', 1278, [138,412,686]],
    ['majin-buu-165-gohan', 1278, [148,422,696]],
    ['majin-buu-170-kid-trunks', 1278, [141,415,688]],
    ['majin-buu-175-goten', 1278, [146,421,696]],
    ['majin-buu-179-piccolo', 1203, [131,526,920]],
    ['majin-buu-183-majin-dabura', 1203, [131,525,918]],
    ['majin-buu-188-majin-babidi', 1276, [145,422,698]],
    ['majin-buu-193-majin-vegeta', 1276, [146,421,694]],
    ['majin-buu-197-majin-buu', 1203, [133,526,918]],
    ['majin-buu-198-majin-buu', 1276, [137,412,685]],
    ['majin-buu-199-majin-buu', 1203, [136,529,921]],
    ['majin-buu-200-majin-buu', 1276, [130,405,679]]
  ]) {
    const image = '/assets/cards/' + id + '.webp?v=test';
    const restored = image.replace('/cards/', '/cards/restored/');
    const wide = left > 1060;
    assert.equal(needsLandscapeRotation(restored), wide, id);
    assert.equal(needsLandscapeRotation(image), false, id);
    for (const [i,stage] of [10,5,0].entries()) {
      const row = scouterPosition({id, image:restored},stage);
      const v3 = scouterPosition({id,image},stage);
      assert.ok(Math.abs(row.left * (wide ? 14.84 : 10.6) - left) < 6, id);
      assert.ok(Math.abs(row.top * (wide ? 10.6 : 14.84) - centers[i]) < 4, id);
      assert.ok(Math.abs(v3.top * 14.84 - [176,499,822][i]) < 1, id);
      assert.equal(v3.left,817 / 1060 * 100);
      assert.equal(row.value,v3.value);
      if (id === 'majin-buu-162-gohan' && stage === 5) assert.equal(row.value,2150000);
    }
  }
});

test('Fusion, Cosmic Anthology and Broly scouters follow the Score numeral rows and retain V3 power values', () => {
  // Left edge of the top plate and all numeral centers measured on 1060 × 1484 proofs.
  for (const [id, left, centers] of [
    ['fusion-010-majin-buu-evil-buu', 784, [174,254,332,411,490,569,649,727,806,885,965]],
    ['fusion-057-majin-buu-piccolo-absorbed', 782, [174,253,332,410,490,569,649,727,806,885,965]],
    ['fusion-058-majin-buu-super-buu', 784, [174,254,332,410,490,570,649,728,806,885,965]],
    ['fusion-092-yamcha-the-amazing', 783, [178,258,336,414,493,572,652,730,809,887,967]],
    ['fusion-099-den-goku', 767, [175,254,334,412,491,570,649,728,807,885,964]],
    ['fusion-100-gohan-earths-protector', 782, [173,253,331,410,489,569,649,727,806,885,965]],
    ['fusion-101-gohan-mystic-empowered', 779, [193,271,347,424,501,579,656,733,810,886,964]],
    ['fusion-103-hercule-goku', 764, [176,255,334,413,492,571,649,728,807,886,964]],
    ['fusion-105-majin-buu-gohan-absorbed', 783, [178,257,335,413,492,572,652,730,809,887,967]],
    ['fusion-106-majin-buu-gotenks-absorbed', 782, [178,258,336,414,493,573,652,730,809,887,967]],
    ['fusion-108-majin-buus-kamikaze-ghost', 779, [172,251,329,409,488,568,647,726,805,884,964]],
    ['fusion-123-vegito', 765, [178,257,335,414,493,572,650,729,808,887,965]],
    ['fusion-124-gotenks-super-saiyan-3', 762, [192,268,346,423,501,577,654,730,808,884,962]],
    ['fusion-125-vegito-super-saiyan', 764, [166,246,327,408,488,570,651,731,812,893,976]],
    ['fusion-p7-vegeta-the-celestial', 772, [184,262,339,416,493,572,650,727,804,882,960]],
    ['kid-buu-saga-previews-03-majin-bibidi-the-mastermind', 770, [171,249,328,406,485,563,641,720,800,876,954]],
    ['cosmic-anthology-ca1-supreme-west-kai', 759, [154,257,360,463,567,671,775,879,982,1086,1189]],
    ['cosmic-anthology-ca2-supreme-west-kai', 759, [151,246,339,434,527,622,717,812,905,1000,1094,1187]],
    ['cosmic-anthology-ca3-supreme-west-kai', 759, [154,241,325,409,498,584,674,759,844,927,1017,1101,1188]],
    ['cosmic-anthology-ca4-dr-willow', 759, [152,256,359,462,566,669,774,877,981,1085,1189]],
    ['cosmic-anthology-ca5-dr-willow', 759, [150,245,338,432,527,621,716,811,904,999,1093,1188]],
    ['cosmic-anthology-ca6-dr-willow', 759, [155,242,327,412,501,585,675,760,845,929,1019,1103,1187]],
    ['cosmic-anthology-ca7-zarbon', 759, [154,257,360,464,568,672,776,880,983,1086,1190]],
    ['cosmic-anthology-ca8-zarbon-transformed', 759, [149,244,337,432,525,621,716,810,904,999,1093,1187]],
    ['cosmic-anthology-ca9-zarbon-fanatical', 759, [158,245,330,415,504,588,678,763,848,931,1021,1105,1189]],
    ['cosmic-anthology-ca10-turles-the-mysterious', 759, [149,251,355,459,563,667,771,874,978,1081,1185]],
    ['cosmic-anthology-ca11-turles-the-proud', 759, [149,252,355,459,563,667,771,875,978,1082,1185]],
    ['cosmic-anthology-ca12-turles-the-saiyan-warrior', 759, [148,251,355,459,563,666,770,874,977,1080,1184]],
    ['cosmic-anthology-ca13-caterpy', 759, [150,253,357,459,563,667,771,875,978,1082,1186]],
    ['cosmic-anthology-ca14-caterpy-the-grappler', 759, [156,259,363,467,571,674,778,881,984,1088,1192]],
    ['cosmic-anthology-ca15-caterpy-the-tenacious', 759, [150,253,357,459,563,667,771,875,978,1082,1186]],
    ['cosmic-anthology-ca19-icarus', 789, [167,272,375,479,583,687,790,893,997,1100,1204]],
    ['broly-movie-promos-b1-broly-the-gentle', 781, [157,236,314,392,471,551,630,709,788,867,947]],
    ['broly-movie-promos-b2-broly-the-electrified', 761, [157,236,314,393,472,551,631,710,790,868,948]],
    ['broly-movie-promos-b3-broly-the-ferocious', 762, [156,235,312,391,470,550,630,708,787,866,946]],
    ['broly-movie-promos-b4-broly-the-unbeatable', 762, [158,238,315,394,473,553,633,711,790,869,950]]
  ]) {
    const image = '/assets/cards/restored/' + id + '.webp';
    let previousBottom = 0;
    for (const [i,y] of centers.entries()) {
      const stage = centers.length - 1 - i;
      const marker = scouterPosition({id,image},stage);
      const v3 = scouterPosition({id},stage);
      const label = id + ' at stage ' + stage;
      assert.ok(Math.abs(marker.top * 14.84 - y) < 4, label);
      if (i === 0) assert.ok(Math.abs(marker.left * 10.6 - left) < 6, label);
      if (id === 'cosmic-anthology-ca19-icarus' && stage === 0) {
        assert.ok(Math.abs(marker.left * 10.6 - 765) < 6, label);
      }
      assert.ok(marker.left + marker.width < 100, label);
      assert.ok(marker.top - marker.height / 2 > previousBottom, label);
      previousBottom = marker.top + marker.height / 2;
      assert.equal(v3.left,817 / 1060 * 100, label);
      assert.equal(marker.value,v3.value, label);
    }
    assert.equal(scouterPosition({id,image},centers.length),null,id);
  }
});

test('V3 stage markers use the actual chart size and GT Backer slots in top-to-bottom order', () => {
  for (const [id,max,first,last] of [
    ['saiyan-158-goku',10,176,822],
    ['world-games-130-gohan-the-energized',12,171,827],
    ['baby-m11-broly',10,178,819],
    ['super-17-080-maron',16,166,830]
  ]) {
    const high = scouterPosition({id},max), low = scouterPosition({id},0);
    assert.ok(Math.abs(high.top * 14.84 - first) < 2, id);
    assert.ok(Math.abs(low.top * 14.84 - last) < 2, id);
    assert.ok(high.height < (low.top - high.top) / max);
  }
  const backerId = 'baby-046-goku-s-chin-break';
  for (const id of ['baby-290-goku','shadow-dragon-272-goku']) {
    const {powerLevels,render} = gtBackers.resolve(id,backerId);
    for (const [i,slot] of render.stageSlots.entries()) {
      const stage = powerLevels.length - 1 - i;
      const row = scouterPosition({id,backerId,powerLevels},stage);
      assert.equal(row.value,powerLevels[stage]);
      assert.ok(Math.abs(row.top * 14.84 - (slot.y + slot.height / 2)) < .01);
    }
  }
});

test('crowded Drill rows fit both dock edges and repack turned, sideways and dragged cards',()=>{
  const layout=source.slice(source.indexOf('function layoutPlayedCards()'),source.indexOf("window.addEventListener('resize'"));
  for(const [width,cardWidth,gap] of [[240,32,7],[342,47.5,8.5],[728,88,18]]){
    const dock={offsetWidth:Math.min(width,6.3*cardWidth+5*gap),columnGap:gap+'px',querySelector:()=>({width:cardWidth+'px'})};
    const cards=Array.from({length:19},(_,i)=>({
      dataset:{card:'0:drills:d'+i,...(i%4===0?{orientation:'landscape'}:{}),
        ...(i%3===0?{x:i%2?'0':'1',y:'0.75'}:{})},style:{},classList:{contains:cls=>cls==='rested'&&i%5===0}
    }));
    const table={clientWidth:width,style:{},dataset:{},querySelectorAll:()=>cards,parentElement:{querySelector:()=>dock},closest:()=>null};
    const context=vm.createContext({getComputedStyle:el=>el,document:{querySelectorAll:()=>[table]}});
    vm.runInContext(layout+'\nlayoutPlayedCards();',context);
    const rects=[];
    for(const {style,classList} of cards){
      const w=parseFloat(style.width),h=parseFloat(style.height);
      assert.equal(Math.min(w,h),cardWidth);
      const turned=classList.contains('rested'),dx=(turned?h:w)/2,dy=(turned?w:h)/2;
      const x=parseFloat(style.left)+w/2,y=parseFloat(style.top)+h/2;
      assert.ok(x-dx>=-0.01&&x+dx<=width+.01&&y-dy>=-0.01&&y+dy<=parseFloat(table.style.height)+.01);
      for(const other of rects)assert.ok(Math.abs(other.x-x)>=other.dx+dx || Math.abs(other.y-y)>=other.dy+dy,'no overlap');
      rects.push({x,y,dx,dy});
    }
  }
});

test('Kid Buu and Bojack scouters line up with printed rows and preserve V3 stages', () => {
  for (const [id,left,centers] of [
    ['kid-buu-034-android-18-the-mom', 782, [158,237,318,398,478,558,637,716,796,876,956]],
    ['kid-buu-045-bulma-the-wife', 782, [161,240,320,400,481,560,640,718,798,877,957]],
    ['kid-buu-047-chi-chi-the-grandmother', 782, [163,243,322,402,481,560,639,718,798,877,956]],
    ['kid-buu-052-hercule-the-everlasting-world-champ', 782, [170,248,327,407,486,564,643,722,801,880,958]],
    ['kid-buu-053-kid-trunks-teenager', 773, [174,253,331,409,487,565,643,720,799,876,954]],
    ['kid-buu-055-kid-buu-majin-buu', 773, [189,265,342,419,496,572,651,726,803,881,956]],
    ['kid-buu-056-kid-buu-majin-buu', 773, [181,257,335,413,491,567,646,722,801,880,955]],
    ['kid-buu-058-majin-dabura-the-redeemed', 782, [164,243,324,403,483,562,642,721,801,879,959]],
    ['kid-buu-066-pan-granddaughter-of-goku', 782, [168,247,327,406,486,564,643,721,801,880,959]],
    ['kid-buu-086-uub', 782, [169,248,328,407,486,565,645,724,804,882,961]],
    ['kid-buu-087-uub-the-quick-learner', 782, [169,248,328,407,486,565,645,724,803,882,961]],
    ['kid-buu-089-videl-the-heroic', 782, [165,245,324,403,484,563,642,721,801,880,959]],
    ['kid-buu-091-yajirobe-retired', 773, [181,258,337,414,493,570,648,724,805,883,958]],
    ['kid-buu-092-yamcha-the-single', 773, [180,256,336,412,490,567,644,721,800,879,954]],
    ['kid-buu-101-gohan-the-bookworm', 773, [182,260,338,416,494,571,649,726,804,883,959]],
    ['kid-buu-104-king-kai-earth-s-mentor', 773, [182,259,338,414,493,570,649,725,804,881,959]],
    ['kid-buu-105-kid-buu-majin-buu', 773, [178,255,333,409,487,564,641,717,796,874,950]],
    ['kid-buu-106-kid-buu-majin-buu', 773, [180,257,335,413,491,568,646,723,801,878,955]],
    ['kid-buu-121-uub-enraged', 773, [190,267,344,420,497,575,651,727,805,883,958]],
    ['kid-buu-122-vegeta-settled-down', 782, [165,244,322,402,481,560,641,719,799,877,956]],
    ['kid-buu-pre5-goku-young-again', 809, [227,296,366,435,508,581,651,719,788,858,928]],
    ['movie-9-bojack-unbound-003-trunks-the-weaponsmaster', 1204, [165,241,320,397,475,551,627,704,781,860,939]],
    ['movie-9-bojack-unbound-004-kogu', 762, [186,289,391,492,592,695,801,906,1013,1114,1215]],
    ['movie-9-bojack-unbound-005-zangya', 762, [192,294,396,496,597,699,806,911,1017,1118,1219]],
    ['movie-9-bojack-unbound-006-bujin', 762, [189,291,393,494,597,699,802,909,1010,1117,1219]],
    ['movie-9-bojack-unbound-007-bido', 762, [177,280,382,484,586,689,792,894,1000,1101,1205]],
    ['movie-9-bojack-unbound-008-bojack', 762, [183,286,387,486,587,692,799,902,1004,1105,1206]],
    ['movie-9-bojack-unbound-009-bojack-the-villainous', 762, [189,291,392,492,592,697,804,908,1010,1110,1213]],
    ['movie-9-bojack-unbound-010-bojack-the-notorious', 762, [190,291,391,490,590,694,801,904,1006,1108,1209]]
  ]) {
    const image = '/assets/cards/restored/' + id + '.webp';
    const wide = id === 'movie-9-bojack-unbound-003-trunks-the-weaponsmaster';
    const w = wide ? 1484 : 1060, h = wide ? 1060 : 1484;
    let bottom = 0;
    for (const [i,y] of centers.entries()) {
      const stage = 10 - i;
      const row = scouterPosition({id,image},stage);
      const v3 = scouterPosition({id},stage);
      assert.equal(row.value,v3.value,id);
      assert.equal(v3.left,817 / 1060 * 100,id);
      assert.ok(Math.abs(row.left * w / 100 - left) < 4,id);
      assert.ok(Math.abs(row.top * h / 100 - y) < 4,id + ' stage ' + stage);
      assert.ok(row.left + row.width < 100 && row.top - row.height / 2 > bottom,id);
      bottom = row.top + row.height / 2;
    }
    assert.ok(bottom < 100,id);
    assert.equal(scouterPosition({id,image},11),null,id);
  }
});
