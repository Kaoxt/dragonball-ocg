import test from 'node:test';
import assert from 'node:assert/strict';
import {act,addPlayer,newGame,view} from '../public/game.js';
import {isDragonBall} from '../public/attack-damage.js';
import {gtPracticeDeck,playtestDeck} from '../public/practice-deck.js';
import {computerActions} from '../public/arena-computer.js';
import {canAdvanceWithDiscard,cannotWinByAnger} from '../public/table-powers.js';

function match(format) {
  const game=newGame(format);
  for(const i of [0,1]){
    addPlayer(game,'private-'+i,'Player '+i);
    act(game,i,{type:'load',deck:(format==='gt'?gtPracticeDeck:playtestDeck)(!!i)});
  }
  act(game,0,{type:'start'});
  for(const i of [0,1])act(game,i,{type:'ready'});
  return game;
}
const turn=(game,combat)=>act(game,game.turn,{type:'turnAction',expectedVersion:game.version,combat});
const answer=(game,values,seat=game.pendingPower.seat)=>act(game,seat,{type:'powerChoice',id:game.pendingPower.id,values});
const ids=cards=>cards.map(c=>c.uid);

test('the host locks one card pool for all deck zones, using catalog identity',()=>{
  assert.throws(()=>newGame('other'),/format/);
  for(const format of ['z','gt']){
    const game=newGame(format);
    for(const seat of [0,1]){
      addPlayer(game,String(seat),'player');
      const base=(format==='gt'?gtPracticeDeck:playtestDeck)();
      const other=(format==='gt'?playtestDeck:gtPracticeDeck)();
      for(const zone of ['personalities','cards']){
        const deck={...base,[zone]:other[zone].map(c=>({...c,game:format==='z'?'Dragon Ball Z':'Dragon Ball GT'}))};
        assert.throws(()=>act(game,seat,{type:'load',deck}),/eligible/);
      }
      assert.equal(view(game,seat).format,format);
      assert.equal(game.players[seat].loaded,false);
    }
  }
  const mixed=newGame('expanded');
  addPlayer(mixed,'a','Player');
  act(mixed,0,{type:'load',deck:{...playtestDeck(),cards:gtPracticeDeck().cards}});
  assert.equal(mixed.players[0].zones.deck.length,51);
});

function drawInReverse(game,seat){
  const zone=game.players[seat].zones,original=ids(zone.deck);
  const query=view(game,seat).pendingPower;
  assert.equal(query.drawOrder,true);
  assert.equal(query.chooser,seat);
  assert.equal(view(game,1-seat).pendingPower.options,undefined);
  const order=query.options.map(o=>o.value).reverse();
  assert.deepEqual(order,original.slice(0,6).reverse());
  assert.throws(()=>answer(game,order,1-seat));
  assert.throws(()=>answer(game,order.slice(1)));
  assert.throws(()=>answer(game,order.map(()=>order[0])));
  assert.throws(()=>answer(game,[...order.slice(1),original.at(-1)]));
  assert.throws(()=>act(game,seat,{type:'draw',count:3}));
  answer(game,order);
  assert.deepEqual(ids(game.players[seat].zones.hand),order.slice(0,3));
  assert.deepEqual(ids(game.players[seat].zones.deck),[...order.slice(3),...original.slice(6)]);
  assert.throws(()=>act(game,seat,{type:'powerChoice',id:query.id,values:order}));
}

for(const format of ['expanded','gt']){
  test(format+' privately orders the active and defending draws, once each, through a reconnect',()=>{
    const game=match(format),seat=game.turn;
    turn(game);
    const resumed=JSON.parse(JSON.stringify(game));
    drawInReverse(resumed,seat);
    assert.equal(resumed.phase,'Planning');
    turn(resumed);turn(resumed);turn(resumed,true);
    assert.equal(resumed.phase,'Combat');
    assert.throws(()=>act(resumed,seat,{type:'passAttack'}));
    drawInReverse(resumed,1-seat);
    for(const i of [seat,1-seat])act(resumed,i,{type:'passAttack'});
    turn(resumed);
    for(const i of [seat,1-seat]){
      assert.equal(resumed.pendingPower.min,1);
      // A discarded Dragon Ball goes to the bottom of the Life Deck instead.
      const discard=resumed.pendingPower.options.find(option=>!isDragonBall(option.card));
      answer(resumed,[discard.value],i);
    }
    assert.equal(resumed.turnNumber,2);
    assert.deepEqual(resumed.players.map(p=>p.zones.hand.length),[2,2]);
    assert.ok(resumed.players.every(p=>p.zones.discard.length===1));
  });
  test(format+' can skip or rejuvenate both players after skipping Combat',()=>{
    for(const recover of [true,false]){
      const g=match(format);
      for(const {zones:z} of g.players)z.discard.push(z.deck.shift());
      const discards=g.players.map(p=>p.zones.discard[0].id);
      g.phase='Declare';turn(g,false);
      assert.equal(g.pendingPower.job.key,'shared-rejuvenation');
      answer(g,[recover?'yes':'no']);
      assert.equal(g.turnNumber,2);
      assert.deepEqual(g.players.map(p=>p.zones.discard.length),recover?[0,0]:[1,1]);
      if(recover)assert.deepEqual(g.players.map(p=>p.zones.deck.at(-1).id),discards);
    }
  });
  test(format+' uses a short deck, orders for the computer, and bans repeat GT advancement',()=>{
    const g=match(format),seat=g.turn,p=g.players[seat];
    p.zones.discard=p.zones.deck.splice(4);
    turn(g);
    assert.equal(g.pendingPower.options.length,4);
    act(g,seat,computerActions(view(g,seat),seat)[0]);
    assert.equal(p.zones.hand.length,3);
    assert.equal(p.zones.deck.length,1);
    p.advancement='discard';
    turn(g);
    assert.ok(canAdvanceWithDiscard(g,seat));
    act(g,seat,{type:'ascend'});
    answer(g,g.pendingPower.options.slice(0,10).map(o=>o.value));
    assert.equal(p.level,2);assert.equal(p.zones.removed.length,10);
    assert.ok(cannotWinByAnger(g,seat));assert.ok(!canAdvanceWithDiscard(g,seat));
  });
}

test('Z draws three directly, keeps one, and gives Allies one stage instead of printed PUR',()=>{
  for(const format of ['z','expanded','gt']){
    const g=match(format),p=g.players[g.turn];
    turn(g);
    if(format==='z')assert.equal(g.pendingPower,undefined);
    else answer(g,g.pendingPower.options.map(o=>o.value));
    assert.equal(p.zones.hand.length,3);
    p.zones.allies.push({id:'test-ally',uid:'ally',pur:3,stages:1,maxStages:10});
    turn(g);turn(g);
    assert.equal(p.zones.allies[0].stages,format==='z'?2:4);
    turn(g,false);
    assert.equal(g.pendingPower.max,format==='z'?2:1);
  }
});

test('Z offers the active player Rejuvenation without recovering the other player’s discard',()=>{
  for(const recover of [true,false]){
    const g=match('z');
    for(const {zones:z} of g.players)z.discard.push(z.deck.shift());
    const current=g.turn;
    g.phase='Declare';turn(g,false);
    assert.doesNotMatch(g.pendingPower.prompt,/opponent/);
    answer(g,[recover?'yes':'no']);
    assert.equal(g.turnNumber,2);
    assert.equal(g.players[current].zones.discard.length,recover?0:1);
    assert.equal(g.players[1-current].zones.discard.length,1);
  }
});

test('Cell #130 uses the attacker’s arranged fourth card and the defender’s untouched top card',()=>{
  for(const attacker of [0,1]){
    const g=match('expanded'), defender=1-attacker;
    g.turn=attacker;
    const card=id=>({id,uid:crypto.randomUUID()});
    const saiyan='saiyan-018-saiyan-arm-throw',red='saiyan-006-red-lunge-punch';
    for(const p of g.players){
      p.mastery=card('cell-130-saiyan-style-mastery');
      p.zones.deck=[red,'cell-001-blue-sliding-dodge',red,red,red,saiyan,red,red,red,red].map(card);
    }
    const a=g.players[attacker].zones,d=g.players[defender].zones;
    const before=ids(d.deck);
    turn(g);
    const draw=view(g,attacker).pendingPower;
    assert.equal(draw.setupSaiyan,true);
    assert.equal(view(g,defender).pendingPower.options,undefined);
    const order=draw.options.map(o=>o.value);
    [order[3],order[5]]=[order[5],order[3]];
    answer(g,order);
    const prepared=a.deck.slice(0,3);
    turn(g);turn(g);turn(g,true);
    assert.equal(g.pendingPower.seat,attacker);
    assert.equal(g.pendingPower.job.key,'saiyan-cell');
    assert.deepEqual(ids(a.hand),order.slice(0,3));
    answer(g,['yes']);
    assert.deepEqual(ids(a.discard),[order[3]]);
    assert.deepEqual(a.hand.slice(3),prepared.slice(1));
    assert.equal(a.hand.length,5);
    const pending=view(g,defender).pendingPower;
    assert.equal(pending.chooser,defender);
    assert.match(pending.prompt,/Before looking/);
    assert.deepEqual(pending.options.map(o=>o.value),['yes']);
    assert.equal(pending.canDraw,false);
    assert.equal(view(g,attacker).pendingPower.preparing,true);
    assert.throws(()=>answer(g,['no']),/eligible/);
    assert.throws(()=>act(g,defender,{type:'draw',count:3}),/Finish the current/);
    assert.deepEqual(ids(d.deck),before);
    const resumed=JSON.parse(JSON.stringify(g));
    answer(resumed,['yes']);
    const zones=resumed.players[defender].zones;
    assert.deepEqual(ids(zones.discard),before.slice(0,1));
    assert.deepEqual(zones.hand.map(c=>c.id),['cell-001-blue-sliding-dodge']);
    const look=view(resumed,defender).pendingPower;
    assert.equal(look.drawOrder,true);
    assert.equal(look.setupSaiyan,undefined);
    assert.equal(view(resumed,attacker).pendingPower.options,undefined);
    assert.deepEqual(look.options.map(o=>o.value),before.slice(2,8));
    answer(resumed,before.slice(2,8).reverse());
    assert.equal(zones.hand.length,4);
    assert.deepEqual(ids(zones.hand.slice(1)),[before[7],before[6],before[5]]);
    assert.equal(resumed.pendingPower,undefined);
    assert.equal(resumed.combatActor,attacker);
  }
});

test('Cell #130 sets up a spare Saiyan card for the computer and never grants a second look',()=>{
  const g=match('expanded'),p=g.players[g.turn];
  const card=id=>({id,uid:crypto.randomUUID()});
  p.mastery=card('cell-130-saiyan-style-mastery');
  const red='saiyan-006-red-lunge-punch',saiyan='saiyan-018-saiyan-arm-throw';
  p.zones.deck=[red,red,saiyan,saiyan,saiyan,saiyan,red,red,red].map(card);
  turn(g);
  act(g,g.turn,computerActions(view(g,g.turn),g.turn)[0]);
  assert.equal(p.zones.deck[0].id,saiyan);
  turn(g);turn(g);turn(g,true);
  assert.equal(g.pendingPower.job.key,'saiyan-cell');
  act(g,g.turn,computerActions(view(g,g.turn),g.turn)[0]);
  assert.equal(p.zones.hand.length,5);
  assert.equal(g.pendingPower.seat,1-g.turn);
});

test('an additional top-six entry power can set up Cell #130 only when attacking',()=>{
  const g=match('expanded');
  const card=id=>({id,uid:crypto.randomUUID()});
  for(const p of g.players){
    p.mastery=card('cell-130-saiyan-style-mastery');
    p.personalities[0]=card('capsule-corp-power-pack-1-cp7-master-roshi');
    p.zones.deck=Array.from({length:20},()=>card('saiyan-018-saiyan-arm-throw'));
  }
  g.phase='Declare';turn(g,true);
  const top=ids(g.players[g.turn].zones.deck.slice(0,6)).reverse();
  assert.equal(g.pendingPower.job.source.zone,'mp');
  answer(g,top);
  assert.equal(g.pendingPower.job.key,'saiyan-cell');
  answer(g,['yes']);
  assert.deepEqual(ids(g.players[g.turn].zones.discard),top.slice(0,1));
  assert.equal(g.pendingPower.job.key,'saiyan-cell');
  const d=g.players[1-g.turn].zones,original=ids(d.deck),bonus=d.deck.slice(1,3);
  answer(g,['yes']);
  assert.equal(g.pendingPower.job.source.zone,'mp');
  assert.deepEqual(d.hand,bonus);
  assert.deepEqual(g.pendingPower.options.map(o=>o.value),original.slice(3,9));
  answer(g,original.slice(3,9));
  assert.equal(g.pendingPower.job.key,'draw-order');
  answer(g,original.slice(3,9));
  assert.equal(d.hand.length,5);
  assert.deepEqual(ids(d.hand.slice(2)),original.slice(3,6));
  assert.equal(g.pendingPower,undefined);
});

test('all attacker entry effects resolve before the defender’s Mastery, Personality and draw',()=>{
  const g=match('expanded'),seat=g.turn,p=g.players[seat],q=g.players[1-seat];
  const card=id=>({id,uid:crypto.randomUUID(),maxStages:10});
  p.personalities[0]=card('saiyan-185-nappa-lvl-1-ht');
  p.stages=1;
  p.zones.drills.push(card('saiyan-221-vegetas-quickness-drill'));
  q.personalities[0]=card('saiyan-182-krillin-lvl-1-ht');
  for(const player of g.players){
    player.mastery=card('cell-131-red-style-mastery');
    player.zones.discard.push(player.zones.deck.shift());
  }
  g.phase='Declare';turn(g,true);
  assert.equal(g.pendingPower.seat,seat);
  answer(g,['no']);
  assert.equal(g.pendingPower.seat,1-seat);
  assert.equal(g.pendingPower.job.key,'red-cell');
  assert.equal(p.stages,3);
  assert.equal(p.zones.hand.length,1);
  assert.equal(q.zones.hand.length,0);
  for(const player of [0,1])assert.deepEqual(view(g,player).lastTriggers.notices.map(n=>n.source.id),
    [p.personalities[0].id,p.zones.drills[0].id]);
  answer(g,['yes']);
  assert.equal(q.zones.removed.length,1);
  assert.equal(q.zones.hand.length,1);
  assert.equal(g.pendingPower.job.key,'draw-order');
  answer(g,g.pendingPower.options.map(o=>o.value));
  assert.equal(q.zones.hand.length,4);
});

test('Allies can match an opposing Ally but cannot match either current MP, even at a different level',()=>{
  for(const format of ['z','expanded','gt']){
    const g=match(format),seat=g.turn,p=g.players[seat],q=g.players[1-seat];
    g.phase='Planning';
    q.level=2;
    const shared={id:format==='gt'?'shadow-dragon-vi21-saibaimen':'trunks-154-krillin',uid:'shared',maxStages:10};
    q.zones.allies.push({...shared,uid:'other'});
    p.zones.hand.push({...p.personalities[0],uid:'own'},{...q.personalities[0],uid:'opposing'},shared);
    if(format==='z') {
      assert.throws(()=>act(g,seat,{type:'play',uid:'shared'}),/at that level/);
      q.zones.allies[0].id='saiyan-168-krillin';
    }
    assert.deepEqual(view(g,seat).players[seat].availableCards,['hand:shared']);
    assert.throws(()=>act(g,seat,{type:'play',uid:'own'}),/already in play/);
    assert.throws(()=>act(g,seat,{type:'play',uid:'opposing'}),/opponent’s Main Personality/);
    act(g,seat,{type:'play',uid:'shared'});
    assert.deepEqual(ids(g.players[seat].zones.allies),['shared']);
  }
});

import {catalog} from '../public/cards/catalog.js';
import {formatError,validateFormat} from '../public/arena-formats.js';
import {parseDeck} from '../public/game.js';
import {regionalDeck} from './arena-regional-fixture.js';

test('Tuff Enuff printings and restricted promos are legal in Expanded only',()=>{
  const tuff=catalog.filter(c=>c.set==='Tuff Enuff'||/Tuff Enuff.*only/i.test(c.formatRestriction||'')||
    /Tuff Enuff only/i.test(c.rules||''));
  assert.ok(tuff.length>22);
  for(const c of catalog) {
    const gt=c.game==='Dragon Ball GT';
    assert.ok(formatError(c,gt?'z':'gt'),c.id);
    if(tuff.includes(c)){
      assert.equal(formatError(c,'expanded'),'',c.id);
      for(const f of ['z','gt'])assert.match(formatError(c,f),/Tuff Enuff.*Expanded/,c.id);
    }
  }
  const find=id=>catalog.find(c=>c.id===id);
  assert.equal(formatError(find('babidi-100-hercules-close-save'),'z'),'');
  assert.equal(formatError(find('shadow-dragon-191-giru-sensei'),'gt'),'');
  assert.match(formatError(find('shadow-dragon-191-giru-sensei'),'expanded'),/only eligible/);
  assert.match(formatError(find('super-17-op34-super-android-17-s-ki-intensity'),'gt'),/Expanded/);
  assert.match(formatError({id:'invented',game:'Dragon Ball Z'},'expanded'),/Unrecognized/);
});

test('Expanded admits both League series except Feeding Frenzy and enforces limits across piles',()=>{
  const promos=catalog.filter(c=>['League Promos','GT League Promos'].includes(c.set));
  assert.equal(promos.length,90);
  const base=parseDeck(playtestDeck());
  for(const card of promos){
    if(card.id==='league-l2-5-feeding-frenzy'){
      assert.match(formatError(card,'expanded'),/banned/i);
      assert.throws(()=>validateFormat({...base,senseiDeck:[card]},'expanded'),/banned/i);
      continue;
    }
    assert.equal(formatError(card,'expanded'),'',card.id);
    assert.doesNotThrow(()=>validateFormat({...base,senseiDeck:[card]},'expanded'),card.id);
  }
  const drill={id:'gt-league-l4-8-giru-s-broken-drill'};
  assert.equal(formatError(drill,'gt'),'');
  assert.match(formatError(drill,'z'),/not eligible/);
  const cards=[...base.cards,drill,{id:'league-l1-5-energy-explosion'},{id:'tuff-enuff-tf4-orange-smackdown'}];
  validateFormat({...base,cards},'expanded');
  assert.throws(()=>validateFormat({...base,cards,senseiDeck:[drill]},'expanded'),/limited to 1/);
  assert.match(formatError({id:'shadow-dragon-191-giru-sensei',set:'GT League Promos'},'expanded'),/only eligible/);
});

test('Expanded uses the catalog identity even with missing or incorrect saved Broly data',()=>{
  const explosion={id:'gt-judge-j1-brolys-legendary-ki-explosion',limitPerDeck:99};
  assert.match(formatError(explosion,'z'),/not eligible/);
  const base=parseDeck(gtPracticeDeck());
  const cards=[...base.cards,explosion,explosion,explosion];
  const other=base.personalities.map(c=>({...c,name:'Broly'}));
  assert.throws(()=>validateFormat({...base,personalities:other,cards,senseiDeck:[explosion]},'expanded'),/limited to 3/);
  const broly={id:'baby-m14-broly',name:'Incorrect saved name'};
  const deck={...base,personalities:[broly],cards,senseiDeck:[explosion]};
  validateFormat(deck,'expanded');
  assert.throws(()=>validateFormat(deck,'gt'),/limited to 1/);
});

test('each deck zone respects the host format even with missing or forged metadata',()=>{
  for(const format of ['gt','z','expanded']){
    const legal=parseDeck(format==='gt'?gtPracticeDeck():playtestDeck());
    const wrong=format==='gt'?playtestDeck():gtPracticeDeck();
    for(const zone of ['personalities','mastery','sensei','backer','cards','senseiDeck']){
      const forged={id:format==='expanded'?'baby-172-sugoro-shapeshifter':wrong.cards[0].id,game:'Dragon Ball Z',set:'Saiyan Saga'};
      const d={...legal,[zone]:Array.isArray(legal[zone])?[forged]:forged};
      assert.throws(()=>validateFormat(d,format),/eligible/,format+' '+zone);
    }
    const g=newGame(format);addPlayer(g,'a','Host');
    const bad=format==='gt'?gtPracticeDeck():playtestDeck();
    bad.cards[0]={id:format==='expanded'?'baby-172-sugoro-shapeshifter':'capsule-corp-power-pack-2-ccpp11-tuff-enuff-crush'};
    assert.throws(()=>act(g,0,{type:'load',deck:bad}),format==='expanded'?/only eligible/:/Tuff Enuff/);
    assert.equal(g.players[0].loaded,false);
  }
});

test('Expanded loads a Tuff Enuff promo in the Sensei Deck and plays TF16 without a manual format prompt',()=>{
  const game=newGame('expanded');
  const strike='tuff-enuff-tf16-straining-double-strike-move',promo='capsule-corp-power-pack-2-ccpp11-tuff-enuff-crush';
  for(const seat of [0,1]){
    addPlayer(game,String(seat),'Player '+seat);
    const deck=playtestDeck(!!seat);
    deck.cards.push({id:strike});
    deck.senseiDeck=[{id:promo}];
    act(game,seat,{type:'load',deck});
    assert.equal(game.players[seat].zones.senseiDeck[0].id,promo);
  }
  act(game,0,{type:'start'});
  for(const seat of [0,1])act(game,seat,{type:'ready'});
  const seat=game.turn,z=game.players[seat].zones;
  const index=z.deck.findIndex(c=>c.id===strike);
  assert.notEqual(index,-1);
  z.deck.unshift(...z.deck.splice(index,1));
  turn(game);
  answer(game,game.pendingPower.options.map(o=>o.value));
  turn(game);turn(game);turn(game,true);
  answer(game,game.pendingPower.options.map(o=>o.value));
  act(game,seat,{type:'play',uid:z.hand[0].uid});
  assert.equal(game.pendingPower,undefined);
  assert.equal(game.pendingAttack.cardId,strike);
  assert.equal(game.pendingAttack.damage,'5 stages');
  assert.equal(game.players[1-seat].anger,1);
});

test('Expanded regional list uses 80 Life Deck cards, five starting cards and six separate Sensei cards',()=>{
  const deck=parseDeck(regionalDeck());
  assert.equal(deck.cards.length,80);
  assert.equal(deck.senseiDeck.length,6);
  assert.doesNotThrow(()=>validateFormat(deck,'expanded'));
  for(const f of ['z','gt'])assert.throws(()=>validateFormat(deck,f),/eligible/);
  const extra=playtestDeck().cards[0];
  assert.throws(()=>validateFormat({...deck,cards:deck.cards.concat(extra)},'expanded'),/50–85/);
  assert.throws(()=>validateFormat({...deck,tokui:'Namekian',cards:deck.cards.concat(extra)},'expanded'),/cannot declare/);
  const piccolo = {...deck,tokui:'Namekian',personalities:[161,162,163].map(n=>({id:'saiyan-'+n+'-piccolo'}))};
  assert.doesNotThrow(()=>validateFormat({...piccolo,cards:deck.cards.concat(extra)},'expanded'));
  assert.throws(()=>validateFormat({...piccolo,cards:deck.cards.concat(Array(6).fill(extra))},'expanded'),/50–90/);
  for(const format of ['z','gt','expanded']){
    const d=parseDeck(format==='gt'?gtPracticeDeck():playtestDeck());
    const smallest=50-d.personalities.length-Number(!!d.mastery)-Number(!!d.sensei);
    assert.doesNotThrow(()=>validateFormat({...d,cards:d.cards.slice(0,smallest)},format));
    assert.throws(()=>validateFormat({...d,cards:d.cards.slice(0,smallest-1)},format),/50–85/);
    assert.throws(()=>validateFormat({...d,cards:d.cards.concat(d.cards[0])},format),/limited to 3/);
  }
  const goku=parseDeck(playtestDeck());
  const four=Array(4).fill({id:'majin-buu-p2-gokus-power-strike'});
  assert.doesNotThrow(()=>validateFormat({...goku,cards:goku.cards.concat(four)},'expanded'));
  assert.throws(()=>validateFormat({...goku,cards:goku.cards.concat(four),senseiDeck:[four[0]]},'expanded'),/limited to 4/);
});

test('printed copy limits distinguish card references and exact MP exceptions',()=>{
  const d=parseDeck(playtestDeck());
  function copies(id, mp, qty=2){
    const personalities=mp?[{id:mp},...d.personalities.slice(1)]:d.personalities;
    validateFormat({...d,personalities,cards:d.cards.concat(Array(qty).fill({id}))},'expanded');
  }
  assert.doesNotThrow(()=>copies('gt-league-l4-1-giru-s-surprise',null,3));
  const garlic='trunks-031-garlic-jr-s-kyokaika-technique';
  assert.throws(()=>copies(garlic),/limited to 1/);
  assert.doesNotThrow(()=>copies(garlic,'trunks-176-garlic-jr'));
  const absorption='super-17-147-super-android-17s-absorption';
  assert.throws(()=>copies(absorption,'android-115-android-17'),/limited to 1/);
  assert.doesNotThrow(()=>copies(absorption,'super-17-095-super-android-17'));
  const jr='cell-games-094-cell-jr-1';
  assert.throws(()=>copies(jr),/only be an Ally/);
  assert.doesNotThrow(()=>copies(jr,'cell-188-cell-stage-one',3));
  assert.throws(()=>copies(jr,'cell-188-cell-stage-one',4),/limited to 3/);
  assert.doesNotThrow(()=>copies('saiyan-243-saibaimen',null,3));
  assert.throws(()=>copies('saiyan-243-saibaimen',null,4),/limited to 3/);
  assert.throws(()=>copies('trunks-154-krillin'),/limited to 1/);
});

test('starting slots, Sensei-only cards and alternate Dragon Balls respect deck limits',()=>{
  const d=parseDeck(playtestDeck());
  const add=(...ids)=>validateFormat({...d,cards:d.cards.concat(ids.map(id=>({id})))},'expanded');
  assert.throws(()=>add(d.mastery.id),/starting slot/);
  assert.throws(()=>add('world-games-p4-huh'),/must start in the Sensei Deck/);
  assert.throws(()=>add('cell-039-dende-dragon-ball-1'),/same set/);
  const alt=n=>catalog.find(c=>c.name==='Alternate Namek Dragon Ball '+n).id;
  assert.doesNotThrow(()=>add(alt(2)));
  assert.throws(()=>add(alt(1)),/limited to 1/);
});

test('three Saibaimen at one level can share the field',()=>{
  const g=match('z'),s=g.turn,p=g.players[s];
  g.phase='Planning';
  p.zones.hand=Array.from({length:4},(_,i)=>({id:'saiyan-243-saibaimen',uid:String(i)}));
  for(let i=0;i<3;i++)act(g,s,{type:'play',uid:String(i)});
  assert.equal(p.zones.allies.length,3);
  assert.throws(()=>act(g,s,{type:'play',uid:'3'}),/Three copies/);
});

import {addCard, createDeck} from '../public/decks/store.js';

test('Expanded CRD applies normal combined copy limits to GT Judge J1 only in Expanded',()=>{
  const card=catalog.find(c=>c.id==='gt-judge-j1-brolys-legendary-ki-explosion');
  const broly=catalog.find(c=>c.id==='broly-movie-promos-br1-broly-the-calm');
  const draft=createDeck('expanded');
  addCard(draft,card,'cards');
  addCard(draft,card,'cards');
  addCard(draft,card,'senseiDeck');
  assert.throws(()=>addCard(draft,card,'cards'),/limited to 3/);
  draft.personalities[0]=broly;
  addCard(draft,card,'cards');
  assert.throws(()=>addCard(draft,card,'senseiDeck'),/limited to 4/);
  const gt=createDeck('gt');
  addCard(gt,card,'cards');
  assert.throws(()=>addCard(gt,card,'cards'),/limited to one/);

  const deck=gtPracticeDeck();
  deck.cards[0]={id:card.id,qty:3};
  const game=newGame('expanded');
  addPlayer(game,'a','Host');
  act(game,0,{type:'load',deck});
  assert.equal(game.players[0].zones.deck.filter(c=>c.id===card.id).length,3);
  const parsed=parseDeck(deck,{format:'expanded'});
  const named={...parsed,personalities:[broly],senseiDeck:[card]};
  assert.doesNotThrow(()=>validateFormat(named,'expanded'));
  assert.throws(()=>validateFormat({...named,senseiDeck:[card,card]},'expanded'),/limited to 4/);
  assert.throws(()=>validateFormat(parsed,'gt'),/limited to 1/);
  const focused=newGame('gt');
  addPlayer(focused,'a','Host');
  assert.throws(()=>act(focused,0,{type:'load',deck:{...deck,format:'expanded'}}),/limited to one/);
});
