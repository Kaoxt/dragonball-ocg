import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame,addPlayer,act,view} from '../public/game.js';
import {catalog} from '../public/cards/catalog.js';
import {enduranceValue} from '../public/attack-damage.js';
import {computerActions} from '../public/arena-computer.js';
import {practiceDeck} from '../public/practice-deck.js';
import {finishFirstPlayer} from './arena-setup-fixture.js';

const physical='saiyan-006-red-lunge-punch', block='frieza-p9-red-blocking-hand', energy='frieza-005-red-energy-disk';
const sphere='trunks-084-trunks-energy-sphere', effect='androids-saga-previews-04-super-saiyan-effect';
const threateningPosition='cell-saga-previews-06-cells-threatening-position';
const assault='kid-buu-065-orange-vegeta-s-assault', drill='frieza-072-black-energy-stamina-drill';
const doubleStrike='world-games-095-red-double-strike', confrontation='trunks-p02-confrontation';
function card(id) {
  const c=catalog.find(c=>c.id===id);
  assert.ok(c,id);
  return {...c,uid:crypto.randomUUID()};
}
function table(owner=0) {
  const g=newGame();
  addPlayer(g,'a','Alice');addPlayer(g,'b','Bob');
  for (const seat of [0,1]) act(g,seat,{type:'load',deck:practiceDeck()});
  act(g,0,{type:'start'});act(g,0,{type:'ready'});act(g,1,{type:'ready'});
  finishFirstPlayer(g);
  Object.assign(g,{phase:'Combat',turn:0,combatActor:owner,combatId:1,combatSequence:0});
  for (const p of g.players) {
    p.mastery=p.sensei=null;
    p.stages=8;p.alignment='Hero';
    p.zones.deck=Array.from({length:30},()=>card(physical));
    p.zones.hand=[];p.zones.discard=[];
  }
  return g;
}
function play(g,id) {
  const c=card(id),seat=g.combatActor;
  g.players[seat].zones.hand.push(c);
  act(g,seat,{type:'play',uid:c.uid});
  return c;
}
function answer(g,...values) {
  const {id,seat}=g.pendingPower;
  act(g,seat,{type:'powerChoice',id,values});
}
function defend(g,id) {
  const seat=1-g.pendingAttack.owner,action={type:'respond',attackVersion:g.pendingAttack.version,choice:'take'};
  if (id) {
    const c=card(id);
    g.players[seat].zones.hand.push(c);
    Object.assign(action,{choice:'card',from:'hand',uid:c.uid});
  }
  act(g,seat,action);
}
const computer=(g,seat)=>computerActions(view(g,seat),seat);
const offered=(g,seat,c,zone='hand')=>view(g,seat).players[seat].availableCards.includes(zone+':'+c.uid);

test('Cell’s Threatening Position lowers only the opposing MP directly to Level 1 from either seat',()=>{
  for (const owner of [0,1]) {
    const other=1-owner,g=table(owner),p=g.players[owner],q=g.players[other];
    const first=q.personalities[0],d=card(drill),ally=card('saiyan-170-raditz');
    p.alignment='Villain';p.level=2;
    Object.assign(q,{level:4,anger:3,power:12345});
    q.zones.drills.push(d);
    q.zones.allies.push(ally);
    q.tablePowers={allyControl:{combat:g.combatId,uid:ally.uid}};
    q.cardEffects={uses:{[first.uid]:{period:g.combatId,count:1}},modifiers:[]};
    const event=play(g,threateningPosition);
    assert.equal(q.level,1);
    assert.equal(q.stages,5);
    assert.equal(q.anger,3);
    assert.equal(q.power,null);
    assert.equal(q.tablePowers.allyControl,undefined);
    assert.ok(offered(g,other,first,'mp'));
    assert.equal(q.zones.discard.at(-1).uid,d.uid);
    assert.deepEqual(g.lastTableEffect.counters,[{owner:other,counter:'level',before:4,after:1}]);
    assert.equal(p.level,2);
    assert.equal(p.zones.removed.at(-1).uid,event.uid);
    assert.equal(g.pendingPower,undefined);
    assert.equal(g.combatActor,other);
  }
});

test('Cell’s Threatening Position leaves a Level 1 or Goku Sensei-protected MP unchanged',()=>{
  for (const level of [1,3]) {
    const g=table(),[p,q]=g.players,d=card(drill);
    p.alignment='Villain';
    q.level=level;
    if(level>1)q.sensei=card('kid-buu-102-goku-sensei');
    q.zones.drills.push(d);
    const current=q.personalities[level-1];
    q.cardEffects={uses:{[current.uid]:{period:g.combatId,count:1}},modifiers:[]};
    const event=play(g,threateningPosition);
    assert.equal(g.pendingPower,undefined);
    assert.equal(p.zones.removed.at(-1).uid,event.uid);
    assert.equal(q.level,level);
    assert.equal(q.stages,8);
    assert.equal(q.zones.drills[0].uid,d.uid);
    assert.equal(q.cardEffects.uses[current.uid].count,1);
    if(level>1)assert.ok(g.log.some(entry=>entry.text.includes('Goku Sensei')));
  }
});

test('Cell’s Threatening Position requires a Villain and waits for Energy Sphere before changing levels',()=>{
  for(const negate of [true,false]){
    const g=table(),[p,q]=g.players,c=card(threateningPosition);
    q.level=3;
    q.zones.hand.push(card(sphere));
    p.zones.hand.push(c);
    assert.ok(!offered(g,0,c));
    assert.throws(()=>act(g,0,{type:'play',uid:c.uid}),/Villains only/);
    p.alignment='Villain';
    act(g,0,{type:'play',uid:c.uid});
    assert.equal(q.level,3);
    assert.equal(g.pendingPower.seat,1);
    answer(g,negate?'yes':'no');
    assert.equal(q.level,negate?3:1);
    assert.equal(p.zones[negate?'discard':'removed'].at(-1).uid,c.uid);
    assert.equal(g.pendingPower,undefined);
  }
});

test('Namek Dragon Ball 2 still lowers one level without refreshing a once-per-game power',()=>{
  const g=table(),q=g.players[1],gohan=card('saiyan-165-gohan');
  g.phase='Planning';
  q.personalities[1]=gohan;
  q.level=3;
  q.cardEffects={uses:{[gohan.uid]:{period:0,count:1}},modifiers:[]};
  play(g,'trunks-003-namek-dragon-ball-2');
  assert.equal(q.level,2);
  assert.equal(q.cardEffects.uses[gohan.uid].count,1);
});

test('Super Saiyan Effect blocks opposing physical attack cards in hand and repeat attacks for one Combat only',()=>{
  for (const owner of [0,1]) {
    const other=1-owner,g=table(other),p=g.players[other];
    p.tokui='Red';
    const repeat=play(g,doubleStrike);
    defend(g,block);
    const punch=card(physical),disk=card(energy);
    p.zones.hand.push(punch,disk);
    play(g,effect);
    assert.equal(g.pendingPower,undefined);
    assert.equal(g.combatActor,other);
    assert.ok(offered(g,other,disk));
    assert.ok(!offered(g,other,punch));
    assert.ok(!offered(g,other,repeat,'combat'));
    assert.ok(!computer(g,other).some(a=>a.type==='attack'&&[repeat.uid,punch.uid].includes(a.uid)));
    assert.throws(()=>act(g,other,{type:'play',uid:punch.uid}),/Super Saiyan Effect/);
    assert.throws(()=>act(g,other,{type:'attack',from:'combat',uid:repeat.uid,previousUse:repeat.lastCombatUse||0}),/Super Saiyan Effect/);
    act(g,other,{type:'passAttack'});
    play(g,physical);
    defend(g,block);
    assert.equal(g.pendingAttack,undefined);
    assert.ok(!offered(g,other,punch));
    g.combatId++;
    assert.ok(offered(g,other,punch));
  }
});

test('Battle Pausing returns up to two discards, raises only the opposing MP and banishes itself',()=>{
  for (const owner of [0,1]) for (const count of [0,1,2,3]) {
    const g=table(owner),p=g.players[owner],q=g.players[1-owner];
    const ally={...card('saiyan-170-raditz'),stages:2};
    q.zones.allies=[ally];
    q.tablePowers={allyControl:{combat:g.combatId,uid:ally.uid,forced:true}};
    q.stages=owner===0?1:8;
    const from=[physical,block,energy].slice(0,count).map(card);
    p.zones.discard=[...from];
    const event=play(g,'saiyan-204-battle-pausing');
    assert.ok(!g.pendingPower);
    assert.deepEqual(p.zones.hand.map(c=>c.uid),from.slice(-2).reverse().map(c=>c.uid));
    assert.deepEqual(p.zones.discard.map(c=>c.uid),from.slice(0,-2).map(c=>c.uid));
    assert.equal(q.stages,owner===0?6:10);
    assert.equal(ally.stages,2);
    assert.equal(p.stages,8);
    assert.deepEqual(p.zones.removed.map(c=>c.uid),[event.uid]);
    assert.equal(g.combatActor,1-owner);
  }
});

test('Energy Sphere stops Battle Pausing before either player benefits',()=>{
  const g=table(),[p,q]=g.players;
  p.zones.discard.push(card(physical),card(energy));
  q.zones.hand.push(card(sphere));
  q.stages=2;
  const event=play(g,'saiyan-204-battle-pausing');
  assert.match(g.pendingPower.prompt,/Energy Sphere/);
  answer(g,'yes');
  assert.equal(p.zones.hand.length,0);
  assert.deepEqual(p.zones.discard.map(c=>c.id),[physical,energy,event.id]);
  assert.equal(q.stages,2);
  assert.equal(p.zones.removed.length,0);
  assert.ok(!g.pendingPower);
});

test('Sphere waits for the opponent’s Event, negates it before revealing hands and spends both cards',()=>{
  const g=table(),p=g.players[0],q=g.players[1],counter=card(sphere),secret=card(energy);
  p.zones.hand.push(counter);
  assert.ok(!offered(g,0,counter));
  assert.throws(()=>act(g,0,{type:'play',uid:counter.uid}),/opponent plays an Event/);
  p.zones.hand=[];
  q.zones.hand.push(counter,secret);
  const event=play(g,confrontation),request=view(g,1).pendingPower;
  assert.equal(request.chooser,1);
  assert.match(request.prompt,/Energy Sphere.*Confrontation/);
  assert.equal(view(g,0).pendingPower.options,undefined);
  assert.ok(!JSON.stringify(view(g,0)).includes(secret.uid));
  assert.throws(()=>act(g,0,{type:'powerChoice',id:request.id,values:['yes']}),/no longer yours/);
  const ai=computer(g,1)[0];
  assert.deepEqual(ai.values,['yes']);
  act(g,1,ai);
  assert.equal(g.pendingPower,undefined);
  assert.equal(g.combatActor,1);
  assert.equal(p.zones.discard[0].uid,event.uid);
  assert.equal(q.zones.discard[0].uid,counter.uid);
  assert.deepEqual(q.zones.hand.map(c=>c.uid),[secret.uid]);
  assert.throws(()=>act(g,1,ai),/no longer yours/);
});

test('Declining Sphere resumes Confrontation once and lets its user choose a card to shuffle back',()=>{
  const g=table(),p=g.players[0],q=g.players[1],counter=card(sphere),target=card(physical);
  q.zones.hand.push(counter,target);
  const event=play(g,confrontation);
  answer(g,'no');
  const request=view(g,0).pendingPower;
  assert.deepEqual(request.options.map(o=>o.value),['1:hand:'+counter.uid,'1:hand:'+target.uid]);
  answer(g,request.options[1].value);
  assert.equal(g.pendingPower,undefined);
  assert.equal(g.combatActor,1);
  assert.equal(p.cardEffects.uses[event.uid].count,1);
  assert.deepEqual(q.zones.hand.map(c=>c.uid),[counter.uid]);
  assert.equal(q.zones.deck.length,31);
});

test('Sphere can negate another Sphere and the original Event then resolves',()=>{
  const g=table(1);
  for (const p of g.players) p.zones.hand.push(card(sphere));
  const punch=card(physical);
  g.players[0].zones.hand.push(punch);
  play(g,effect);
  answer(g,'yes');
  assert.equal(view(g,1).pendingPower.chooser,1);
  answer(g,'yes');
  assert.equal(g.pendingPower,undefined);
  assert.equal(g.combatActor,0);
  assert.ok(!offered(g,0,punch));
  for (const p of g.players) assert.equal(p.zones.discard.filter(c=>c.id===sphere).length,1);
});

test('Sphere can interrupt an Event attack before costs and never interrupts an Energy Combat attack',()=>{
  const g=table(),p=g.players[0],q=g.players[1];
  q.zones.hand.push(card(sphere));
  play(g,'kid-buu-123-vile-energy');
  assert.equal(p.stages,8);
  assert.equal(g.pendingAttack,undefined);
  answer(g,'yes');
  assert.equal(p.stages,8);
  assert.equal(g.pendingAttack,undefined);
  assert.equal(g.combatActor,1);
  p.zones.hand.push(card(sphere));
  const attack=play(g,'android-070-orange-stare-down');
  assert.equal(g.pendingAttack.cardId,attack.id);
  assert.equal(g.pendingPower,undefined);
  defend(g);
  assert.equal(g.combatActor,0);
});

test('Sphere can interrupt an Event defense before stage payment or allow the block to resolve',()=>{
  for (const negate of [true,false]) {
    const g=table(),p=g.players[0],q=g.players[1];
    p.zones.hand.push(card(sphere));
    play(g,energy);
    defend(g,'trunks-017-black-defensive-aura');
    assert.equal(view(g,0).pendingPower.chooser,0);
    assert.equal(q.stages,8);
    answer(g,negate?'yes':'no');
    assert.equal(g.pendingPower,undefined);
    assert.equal(g.pendingAttack,undefined);
    assert.equal(q.stages,negate?8:7);
    assert.equal(q.zones.deck.length,negate?24:30);
    assert.equal(g.combatActor,1);
  }
});

test('Orange Vegeta’s Assault survives a block and can pay one Drill for each subsequent AT +3 attack',()=>{
  const g=table(),p=g.players[0],one=card(drill),two=card(drill);
  p.zones.drills.push(one,two);
  assert.equal(view(g,0).assaultAttackOption,false);
  play(g,assault);
  assert.equal(g.pendingPower,undefined);
  defend(g,block);
  assert.equal(view(g,0).assaultAttackOption,false);
  act(g,1,{type:'passAttack'});
  const repeat=()=>act(g,0,{type:'assaultAttack',expectedVersion:g.version});
  assert.equal(view(g,0).assaultAttackOption,true);
  assert.equal(view(g,1).assaultAttackOption,false);
  assert.throws(()=>act(g,0,{type:'assaultAttack',expectedVersion:g.version-1}),/changed/);
  repeat();
  assert.deepEqual(view(g,0).pendingPower.options.map(o=>o.value),[one.uid,two.uid]);
  assert.throws(()=>answer(g,one.uid,two.uid),/required number/);
  assert.throws(()=>answer(g,'not-a-drill'),/eligible/);
  answer(g);
  assert.equal(p.zones.drills.length,2);
  assert.equal(g.combatActor,0);
  repeat();
  answer(g,two.uid);
  assert.deepEqual(p.zones.drills.map(c=>c.uid),[one.uid]);
  assert.equal(p.zones.discard.at(-1).uid,two.uid);
  assert.equal(g.pendingAttack.type,'physical');
  assert.equal(g.pendingAttack.damage,'AT +3 stages');
  assert.equal(g.pendingAttack.from,'rule');
  defend(g,block);
  act(g,1,{type:'passAttack'});
  act(g,0,computer(g,0).find(a=>a.type==='assaultAttack'));
  act(g,0,computer(g,0)[0]);
  assert.equal(p.zones.drills.length,0);
  const before=g.players[1].stages;
  defend(g);
  assert.ok(g.players[1].stages<=before-3);
  act(g,1,{type:'passAttack'});
  assert.equal(view(g,0).assaultAttackOption,false);
  assert.throws(repeat,/eligible Drill/);
  p.zones.drills.push(card(drill));
  p.mastery=card('majin-buu-131-freestyle-mastery');
  assert.equal(view(g,0).assaultAttackOption,false);
  p.mastery=null;
  assert.equal(view(g,0).assaultAttackOption,true);
  g.combatId++;
  assert.equal(view(g,0).assaultAttackOption,false);
});

test('An unaffordable Event never opens a Sphere window or traps a defender',()=>{
  const g=table(),p=g.players[0],q=g.players[1];
  const aura=card('trunks-017-black-defensive-aura');
  p.zones.hand.push(card(sphere));
  q.zones.hand.push(aura);
  q.stages=0;
  play(g,energy);
  assert.equal(offered(g,1,aura),false);
  assert.throws(()=>act(g,1,{type:'respond',choice:'card',from:'hand',uid:aura.uid,
    attackVersion:g.pendingAttack.version}),/Not enough power stages/);
  assert.equal(g.pendingPower,undefined);
  defend(g);
  assert.equal(g.combatActor,1);
  const meeting=card('lost-episodes-001-a-meeting-of-the-minds');
  q.zones.hand.push(meeting);
  assert.throws(()=>act(g,1,{type:'play',uid:meeting.uid}),/Not enough cards in hand/);
  q.zones.hand.push(card(sphere));
  act(g,1,{type:'play',uid:meeting.uid});
  answer(g,'yes');
  // A counter-Sphere would leave fewer than the two cards required for the cost.
  assert.equal(g.pendingPower,undefined);
  assert.equal(g.combatActor,0);
  assert.equal(q.zones.hand.length,2);
});

test('Caught Off Guard Drill suppresses a named Sphere without stopping the Event',()=>{
  const g=table(),q=g.players[1],counter=card(sphere),punch=card(physical);
  q.zones.hand.push(counter,punch);
  g.players[0].zones.drills.push({...card('cell-games-111-caught-off-guard-drill'),namedCard:counter.name});
  play(g,effect);
  assert.equal(g.pendingPower,undefined);
  assert.equal(g.combatActor,1);
  assert.ok(!offered(g,1,punch));
  assert.equal(q.zones.hand.length,2);
});

test('Sphere interrupts West Kai’s Pure Defense before the draw and resumes her parity choice once',()=>{
  for (const negate of [true,false]) {
    const g=table(),p=g.players[0],q=g.players[1];
    q.personalities=[1,2,3].map(n=>card('cosmic-anthology-ca'+n+'-supreme-west-kai'));
    p.zones.hand.push(card(sphere));
    q.zones.hand.push(card('movie-8-broly-the-legendary-super-saiyan-024-pure-defense'));
    play(g,physical);
    assert.equal(g.pendingPower.key,'pure');
    answer(g,'yes');
    assert.equal(g.pendingPower.job.key,'energy-sphere');
    assert.equal(q.zones.deck.length,30);
    const restored=JSON.parse(JSON.stringify(g));
    answer(restored,negate?'yes':'no');
    assert.equal(restored.pendingPower.key,'westKaiParity');
    assert.equal(restored.players[1].zones.deck.length,negate?30:29);
    assert.equal(restored.players[1].zones.discard.length,1);
    answer(restored,'odd');
    assert.equal(restored.pendingPower,undefined);
    assert.equal(restored.pendingAttack,undefined);
    assert.equal(restored.lastDamage.blocked,true);
    assert.equal(restored.players[0].anger,negate?1:0);
  }
});

test('A negated Event defense still permits manual damage resolution without a second defense',()=>{
  const g=table();
  g.players[0].zones.hand.push(card(sphere));
  play(g,energy);
  g.pendingAttack.damage='Variable damage';
  defend(g,'cell-078-smokescreen');
  answer(g,'yes');
  assert.equal(g.players[1].zones.discard[0].id,'cell-078-smokescreen');
  assert.equal(g.pendingPower.manual,true);
  assert.match(g.pendingPower.prompt,/attack hits/);
  answer(g,'done');
  assert.equal(g.pendingAttack,undefined);
  assert.equal(g.combatActor,1);
});

const teamWork='league-l3-team-work-kamehameha';
const blackBody='infogrames-game-boy-gb6-black-body-destruction';
const ally=(stages,id='saiyan-158-goku')=>({...card(id),stages});
test('Team Work Kamehameha cannot charge the MP or pool stages across Allies',()=>{
  for(const seat of [0,1]){
    const g=table(seat),p=g.players[seat],attack=card(teamWork);
    p.zones.hand.push(attack);
    for(const allies of [[],[ally(2),ally(3)],[{...ally(7),faceDown:true}]]){
      p.zones.allies=allies;
      assert.equal(offered(g,seat,attack),false);
      const before=structuredClone(g);
      assert.throws(()=>act(g,seat,{type:'play',uid:attack.uid}),/Ally/);
      assert.deepEqual(g,before);
      assert.throws(()=>act(g,seat,{type:'attack',from:'hand',uid:attack.uid}),/Ally/);
      assert.deepEqual(g,before);
    }
  }
});

test('Team Work Kamehameha charges only the selected eligible Ally before the opponent responds',()=>{
  const g=table(),p=g.players[0],a=ally(4),b=ally(6,'saiyan-164-gohan'),low=ally(3,'saiyan-082-tien');
  p.stages=0;
  p.zones.allies=[a,low,b];
  const attack=card(teamWork);
  p.zones.hand.push(attack);
  assert.equal(offered(g,0,attack),true);
  act(g,0,{type:'play',uid:attack.uid});
  assert.equal(g.pendingPower.key,'allyPayer');
  assert.deepEqual(g.pendingPower.options.map(o=>o.value),[a.uid,b.uid]);
  assert.equal(view(g,1).pendingPower.options,undefined);
  assert.throws(()=>answer(g,low.uid),/eligible/);
  assert.throws(()=>answer(g,a.uid,b.uid),/required number/);
  answer(g,b.uid);
  assert.ok(!g.pendingPower);
  assert.equal(g.pendingAttack.paidStages,4);
  assert.equal(g.pendingAttack.performerUid,p.personalities[0].uid);
  assert.deepEqual(p.zones.allies.map(c=>c.stages),[4,3,2]);
  assert.equal(p.stages,0);
  defend(g);
  assert.equal(g.lastDamage.life,10);
  assert.ok(p.zones.discard.includes(attack));
});

test('Orange Mastery offers only affordable Team Work choices and still charges an Ally',()=>{
  const g=table(1),p=g.players[1];
  p.mastery=card('trunks-146-orange-style-mastery');
  p.zones.allies=[ally(3)];
  const attack=card(teamWork);
  p.zones.hand.push(attack);
  assert.ok(offered(g,1,attack));
  act(g,1,{type:'play',uid:attack.uid});
  assert.deepEqual(g.pendingPower.options.map(o=>o.value),['cost']);
  answer(g,'cost');
  assert.equal(p.stages,8);
  assert.equal(p.zones.allies[0].stages,0);
  assert.equal(g.pendingAttack.paidStages,3);
  defend(g);
  assert.equal(g.lastDamage.life,10);
});

function levelFive(g,seat){
  const p=g.players[seat];
  p.personalities=['194-majin-buu','195-majin-buu-the-rotund','196-majin-buu-pink-people-eater','114-majin-buu','151-majin-buu'].map(id=>card('majin-buu-'+id));
  p.level=5;
  p.zones.discard=Array.from({length:12},()=>card(physical));
  return p.personalities[4];
}
test('Majin Buu level 5 may shuffle ten chosen discards instead of attacking, once per Combat',()=>{
  for(const seat of [0,1]){
    const g=table(seat),buu=levelFive(g,seat),p=g.players[seat];
    const ability=()=>view(g,seat).players[seat].cardPowers[buu.uid].actions.find(a=>a.insteadOfAttack);
    assert.equal(ability().reason,'');
    const before=p.zones.deck.length;
    act(g,seat,{type:'usePower',from:'mp',uid:buu.uid,key:'card',previousUse:0});
    assert.ok(!g.pendingAttack);
    assert.equal(g.pendingPower.min,10);
    assert.equal(g.pendingPower.max,10);
    const choices=g.pendingPower.options.map(o=>o.value);
    assert.throws(()=>answer(g,...choices.slice(1)),/required number/);
    answer(g,...choices.slice(2));
    assert.equal(p.zones.deck.length,before+10);
    assert.equal(p.zones.discard.length,2);
    assert.equal(g.combatActor,1-seat);
    assert.ok(!g.pendingAttack && !g.pendingPower);
    act(g,1-seat,{type:'passAttack'});
    assert.match(ability().reason,/Already used/);
    assert.throws(()=>act(g,seat,{type:'attack',uid:buu.uid,from:'mp'}),/already been used/);
  }
});
test('Majin Buu level 5 can still use the focused attack without also shuffling',()=>{
  const g=table(),buu=levelFive(g,0),p=g.players[0];
  act(g,0,{type:'attack',from:'mp',uid:buu.uid});
  assert.equal(g.pendingAttack.focused,true);
  assert.ok(!g.pendingPower);
  defend(g);
  assert.equal(g.lastDamage.stages,8);
  assert.equal(g.lastDamage.life,2);
  assert.equal(p.zones.discard.length,12);
  act(g,1,{type:'passAttack'});
  assert.throws(()=>act(g,0,{type:'usePower',from:'mp',uid:buu.uid,key:'card',previousUse:buu.lastPowerVersion}),/Already used/);
});

test('Black Body Destruction discards one opposing card with a declared Tokui-Waza on attack or physical block, then is banished',()=>{
  for(const asBlock of [false,true])for(const tokui of ['Black','Orange','']){
    const seat=asBlock?1:0,g=table(),p=g.players[seat],other=g.players[1-seat];
    p.tokui=tokui;
    other.zones.hand=[card(energy),card(physical)];
    const before=new Set(other.zones.hand.map(c=>c.uid));
    if(asBlock){
      play(g,physical);
      defend(g,blackBody);
      assert.equal(g.lastDamage.blocked,true);
    }else{
      play(g,blackBody);
      assert.ok(!g.pendingPower);
      assert.equal(other.zones.hand.length,tokui?1:2);
      defend(g,block);
    }
    assert.ok(!g.pendingPower && !g.pendingAttack);
    assert.equal(other.zones.hand.length,tokui?1:2);
    assert.equal(other.zones.discard.filter(c=>before.has(c.uid)).length,tokui?1:0);
    assert.equal(p.zones.removed.filter(c=>c.id===blackBody).length,1);
  }
});
test('Black Body Destruction handles an empty opposing hand without a prompt and cannot block energy',()=>{
  const g=table();
  g.players[0].tokui='Black';
  play(g,blackBody);
  defend(g);
  assert.equal(g.players[0].zones.removed[0].id,blackBody);
  const other=card(blackBody);
  g.players[0].zones.hand=[other];
  play(g,energy);
  assert.equal(offered(g,0,other),false);
});

test('the computer considers Buu’s recovery at low life and when it cannot perform a physical attack',()=>{
  for(const restricted of [false,true]){
    const g=table(1),buu=levelFive(g,1),p=g.players[1];
    if(restricted){
      p.cardEffects={uses:{},modifiers:[],forbiddenAttack:'physical',forbiddenSequence:g.combatSequence};
      assert.match(view(g,1).players[1].cardPowers[buu.uid].attackReason,/prevents physical/);
      assert.ok(!computer(g,1).some(move=>move.type==='attack' && move.uid===buu.uid));
    }else p.zones.deck.length=1;
    const before=p.zones.deck.length;
    const [move]=computer(g,1);
    assert.equal(move.type,'usePower');
    act(g,1,move);
    const [choice]=computer(g,1);
    assert.equal(choice.values.length,10);
    act(g,1,choice);
    assert.equal(p.zones.deck.length,before+10);
    assert.ok(!g.pendingAttack && !g.pendingPower);
  }
});

test('Straining Defense Move retains search and counter timing across the V3 Event relabel',()=>{
  const id='frieza-023-straining-defense-move';
  assert.equal(card(id).type,'Event');
  for(const owner of [0,1])for(const original of [false,true]){
    const target=card(id);
    if(original)Object.assign(target,{type:'Combat',rules:'Original printed wording.'});
    const g=table(owner),q=g.players[1-owner];
    g.players[owner].zones.hand.push(target);
    q.zones.hand.push(card(sphere));
    q.zones.drills.push(card(drill));
    act(g,owner,{type:'play',uid:target.uid});
    assert.match(g.pendingPower.prompt,/banish 1 opposing Drill/);
    const search=table(owner),p=search.players[owner];
    p.tokui='Orange';
    p.zones.deck=[target,card(energy),card(physical)];
    play(search,'lost-episodes-072-orange-uppercut');
    answer(search,'yes');
    assert.ok(search.pendingPower.options.some(option=>option.value===target.uid));
  }
});

const fatherId='shadow-dragon-118-gohan-the-father';
function fatherTable(seat,id='baby-133-gohan') {
  const g=table(seat),p=g.players[seat];
  p.personalities=[card(id),card(fatherId),card('shadow-dragon-117-gohan-super-saiyan')];
  for (const c of p.personalities) c.maxStages=c.powerLevels?.length-1||10;
  p.level=2;
  return g;
}
function useMP(g,seat) {
  const p=g.players[seat],c=p.personalities[p.level-1];
  act(g,seat,{type:'usePower',key:'card',from:'mp',uid:c.uid,previousUse:c.lastPowerVersion||0});
}
test('Gohan the Father borrows the actual Level 1 energy attack, preserving its cost and his own +6',()=>{
  for(const seat of [0,1]){
    const g=fatherTable(seat),p=g.players[seat],[lower,father]=p.personalities;
    p.stages=3;
    assert.ok(!offered(g,seat,father,'mp'));
    p.stages=8;
    const v=view(g,seat),power=v.players[seat].cardPowers[father.uid];
    assert.ok(offered(g,seat,father,'mp'));
    assert.match(power.actions[0].label,/Level 1.*Energy attack/);
    assert.deepEqual(power.exceptions,[]);
    assert.match(v.attackPreviews[father.uid],/18 life cards/);
    assert.ok(!p.cardEffects?.gohanLevelOneTurn);
    const move=computer(g,seat).find(a=>a.uid===father.uid);
    assert.ok(move);
    act(g,seat,move);
    assert.equal(p.stages,4);
    assert.equal(g.pendingAttack.cardId,lower.id);
    assert.equal(g.pendingAttack.performerUid,father.uid);
    defend(g);
    assert.equal(g.lastDamage.life,18);
    act(g,1-seat,{type:'passAttack'});
    assert.ok(!offered(g,seat,father,'mp'));
    assert.throws(()=>useMP(g,seat),/already been used/i);
    assert.throws(()=>act(g,seat,{type:'attack',uid:father.uid,from:'mp'}),/already|processed/i);
    assert.equal(p.stages,4);
  }
});
test('Shadow Dragons #118 carries the Level 1 use across advancement, returning to a level and a second Combat, not into the next turn',()=>{
  for (const seat of [0,1]) {
    const g=fatherTable(seat,'trunks-170-gohan-the-furious'),p=g.players[seat],[lower,father]=p.personalities;
    p.level=1;
    act(g,seat,{type:'attack',from:'mp',uid:lower.uid});
    defend(g);
    act(g,1-seat,{type:'passAttack'});
    const level=delta=>act(g,seat,{type:'counter',counter:'level',delta});
    level(1);
    assert.ok(!offered(g,seat,father,'mp'));
    assert.throws(()=>useMP(g,seat),/already been used/i);
    level(-1);
    level(1);
    g.combatId++;
    assert.ok(!offered(g,seat,father,'mp'));
    assert.throws(()=>useMP(g,seat),/Level 1 power has already been used this turn/);
    assert.throws(()=>act(g,seat,{type:'usePower',key:'card',from:'mp',uid:lower.uid,previousUse:lower.lastPowerVersion}),/current Main Personality/);
    g.turnNumber++;
    g.turn=1-g.turn;
    g.combatId++;
    assert.ok(offered(g,seat,father,'mp'));
    useMP(g,seat);
    assert.equal(g.pendingAttack.type,'physical');
    assert.equal(g.pendingAttack.uid,lower.uid);
  }
});
test('Gohan the Father respects the timing and usage of Gohan the Champion and cannot borrow an unrelated card',()=>{
  for(const seat of [0,1]){
    const g=fatherTable(seat,'cell-164-gohan-the-champion'),p=g.players[seat],father=p.personalities[1];
    g.turn=seat;
    assert.ok(!offered(g,seat,father,'mp'));
    assert.throws(()=>useMP(g,seat),/opponent declared/);
    g.turn=1-seat;
    assert.ok(offered(g,seat,father,'mp'));
    useMP(g,seat);
    assert.equal(p.zones.hand.length,1);
    assert.equal(g.combatActor,1-seat);
    act(g,1-seat,{type:'passAttack'});
    assert.ok(!offered(g,seat,father,'mp'));
    const other=fatherTable(seat,'saiyan-160-goku');
    assert.ok(!offered(other,seat,other.players[seat].personalities[1],'mp'));
    assert.throws(()=>useMP(other,seat),/no available activated power/);
  }
});
test('Gohan the Father forwards entering powers without spending a declined option or repeating an accepted one',()=>{
  const g=fatherTable(0,'irwin-toys-ir2-super-saiyan-gohan'),p=g.players[0];
  const enter=()=>{
    g.phase='Declare';
    act(g,0,{type:'phase',combat:true});
  };
  enter();
  assert.match(g.pendingPower.prompt,/draw a card/i);
  answer(g,'no');
  assert.equal(p.zones.hand.length,0);
  enter();
  answer(g,'yes');
  assert.equal(p.zones.hand.length,1);
  enter();
  assert.ok(!g.pendingPower);
  assert.equal(p.zones.hand.length,1);
});
test('Gohan the Father retains Gohan’s constant hand protection after spending his Level 1 discard waiver',()=>{
  const champion='scoring-zone-sz3-champion-drill';
  for(const seat of [0,1]){
    const g=fatherTable(seat,'majin-buu-161-gohan'),p=g.players[seat],q=g.players[1-seat];
    p.level=1;
    const drill=card(champion);
    p.zones.drills.push(drill);
    assert.ok(offered(g,seat,drill,'drills'));
    act(g,seat,{type:'usePower',from:'drills',uid:drill.uid,key:'card',previousUse:0});
    assert.match(g.pendingPower.prompt,/Gohan/);
    answer(g,'yes');
    assert.equal(p.zones.hand.length,2);
    act(g,seat,{type:'counter',counter:'level',delta:1});
    assert.equal(p.level,2);
    q.tokui='Black';
    play(g,blackBody);
    assert.equal(p.zones.hand.length,2);
    defend(g);
    const another=card(champion);
    p.zones.drills.push(another);
    act(g,seat,{type:'usePower',from:'drills',uid:another.uid,key:'card',previousUse:0});
    assert.match(g.pendingPower.prompt,/Pay the cost/);
    answer(g,g.pendingPower.options[0].value);
    assert.equal(p.zones.hand.length,3);
    g.turnNumber++;
    g.combatId++;
    g.combatActor=seat;
    act(g,seat,{type:'usePower',from:'drills',uid:another.uid,key:'card',previousUse:another.lastPowerVersion});
    assert.match(g.pendingPower.prompt,/Gohan/);
    answer(g,'yes');
    assert.equal(p.zones.hand.length,5);
  }
});
test('Gohan the Father inherits the Level 1 Endurance constant only when his personality powers are active',()=>{
  const g=fatherTable(0,'babidi-098-gohan-energized'),p=g.players[0];
  p.mastery=card('shadow-dragon-231-saiyan-tactical-mastery');
  p.tokui='Saiyan';
  const named=card('saiyan-026-gohans-physical-attack');
  assert.equal(enduranceValue(named,p,g,0),3);
  assert.ok(!offered(g,0,p.personalities[1],'mp'));
  p.cardEffects={personalityDisabled:g.combatId};
  assert.equal(enduranceValue(named,p,g,0),0);
  delete p.cardEffects.personalityDisabled;
  p.level=3;
  assert.equal(enduranceValue(named,p,g,0),0);
});
test('Saiyan #164 can trigger after an energy hit and advancing into Gohan the Father cannot grant it again',()=>{
  const g=fatherTable(1,'saiyan-164-gohan'),p=g.players[1];
  p.level=1;p.anger=4;p.advancement='anger';p.sensei=card('kid-buu-102-goku-sensei');
  assert.ok(!offered(g,1,p.personalities[0],'mp'));
  g.combatActor=0;
  play(g,energy);
  defend(g);
  assert.match(g.pendingPower.prompt,/Raise Gohan/);
  answer(g,'yes');
  assert.equal(p.level,2);
  assert.ok(!offered(g,1,p.personalities[1],'mp'));
  g.combatId++;
  g.combatActor=0;
  play(g,energy);
  defend(g);
  assert.ok(!g.pendingPower);
});
