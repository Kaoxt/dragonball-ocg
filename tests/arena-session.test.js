import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newGame, addPlayer, act, view, parseDeck } from '../public/game.js';
import {observeHandChoice} from '../public/arena-hand-learning.js';
import {observeTableChoice, tableState} from '../public/arena-table-learning.js';
import {startPracticeLearning, observePractice, decisionMemory, sharePractice} from '../public/arena-practice-learning.js';
import {catalog} from '../public/cards/catalog.js';
import {computerActions} from '../public/arena-computer.js';
import { practiceDeck, playtestDeck } from '../public/practice-deck.js';
import { exportDeck } from '../public/decks/store.js';
import { characterHTML } from '../public/arena-character.js';
import { practiceTendencies, finishPractice, observeCombat } from '../public/arena-computer-memory.js';
import { saveArenaSession, readArenaSession, clearArenaSession, sessionToRestore } from '../public/arena-session.js';

function storage(t) {
  const values = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  t.after(() => { if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous); else delete globalThis.sessionStorage; });
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, writable: true, value: {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)
  } });
  return values;
}
function practice() {
  const game = newGame();
  addPlayer(game, 'practice-a', 'You'); addPlayer(game, 'practice-b', 'Opponent');
  act(game, 0, { type: 'load', deck: practiceDeck() });
  act(game, 1, { type: 'load', deck: practiceDeck(true) });
  act(game, 0, { type: 'start' });
  act(game, 0, { type: 'ready' }); act(game, 1, { type: 'ready' });
  return game;
}
test('avatars travel with each deck through setup, both seats, level changes and refresh', t => {
  storage(t);
  const game = newGame();
  const forms = ['goku-ssj3-z','goku-ssj4-gt'];
  for (const [seat,avatarId] of forms.entries()) {
    const deck = exportDeck({...practiceDeck(),senseiDeck:[],avatarId});
    assert.equal(deck.avatarId, avatarId);
    addPlayer(game, 'secret-'+seat, 'Player '+seat);
    act(game, seat, {type:'load',deck});
  }
  act(game, 0, {type:'start'});
  act(game, 0, {type:'ready'});
  act(game, 1, {type:'ready'});
  act(game, 0, {type:'counter',counter:'level',delta:1});
  assert.equal(saveArenaSession({kind:'practice',seat:0,game}),true);
  const restored = readArenaSession().game;
  for (const seat of [0,1]) {
    const {players} = view(restored,seat);
    assert.deepEqual(players.map(p=>p.avatarId), forms);
    for (const [owner,p] of players.entries()) {
      const noCrop = () => assert.fail('A supported MP must use its avatar');
      assert.ok(characterHTML(p,noCrop).includes(`src="/arena/portraits/${forms[owner]}.webp"`));
      assert.ok(characterHTML(p,noCrop,{hd:true}).includes(`src="/arena/portraits/hd/${forms[owner]}.webp"`));
    }
  }
});
test('stale or untrusted form IDs revert to the MP default, even when reloading a different deck', () => {
  for (const avatarId of ['vegeta','../../bad','https://example.org/fake','" onerror="bad',{},['goku-ssj-z']]) {
    assert.equal(parseDeck({...practiceDeck(),avatarId}).avatarId,null);
  }
  const game = newGame();
  addPlayer(game,'secret','Tester');
  act(game,0,{type:'load',deck:{...practiceDeck(),avatarId:'goku-ssj-z'}});
  assert.equal(game.players[0].avatarId,'goku-ssj-z');
  act(game,0,{type:'load',deck:practiceDeck(true)});
  assert.equal(game.players[0].avatarId,null);
  const kai = {personalities:[1,2,3].map(level=>({id:`cosmic-anthology-ca${level}-supreme-west-kai`}))};
  for (const level of [1,2,3]) {
    const markup = characterHTML({...kai,level},()=>assert.fail('card crop'),{hd:true});
    assert.match(markup,/src="\/arena\/portraits\/hd\/supreme-west-kai\.webp"/);
  }
});
test('practice refresh restores exact deck order, cards, positions, counters, turn, log and Undo', t => {
  storage(t);
  const game = practice();
  act(game, 1, { type: 'draw', count: 3 });
  const uid = game.players[1].zones.hand[0].uid;
  act(game, 1, { type: 'move', from: 'hand', to: 'combat', uid, position: { x: .7, y: .3 } });
  act(game, 1, { type: 'rest', from: 'combat', uid });
  act(game, 1, { type: 'flip', from: 'combat', uid });
  act(game, 0, { type: 'phase' });
  const beforeCounter = structuredClone(game);
  act(game, 1, { type: 'counter', counter: 'stages', delta: 1 });
  assert.equal(saveArenaSession({ kind: 'practice', seat: 1, game }), true);
  const restored = readArenaSession();
  assert.equal(restored.seat, 1); assert.deepEqual(restored.game, game);
  assert.notEqual(restored.game, game);
  assert.deepEqual(view(restored.game, 1), view(game, 1));
  act(restored.game, 1, { type: 'undo' });
  assert.equal(restored.game.players[1].stages, beforeCounter.players[1].stages);
  assert.deepEqual(restored.game.players[1].zones, beforeCounter.players[1].zones);
});
test('multiplayer remembers only its room and an explicit invite wins over saved practice', t => {
  storage(t);
  const room = 'a'.repeat(32), other = 'b'.repeat(32);
  saveArenaSession({ kind: 'room', room });
  assert.deepEqual(readArenaSession(), { kind: 'room', room });
  assert.deepEqual(sessionToRestore('', readArenaSession()), { kind: 'room', room });
  assert.deepEqual(sessionToRestore('#' + other, { kind: 'practice', game: practice(), seat: 0 }), { kind: 'room', room: other });
  clearArenaSession(); assert.equal(readArenaSession(), null);
});
test('practice saved during the former Non-Combat step restores as Planning', t => {
  storage(t);
  const game = practice(); game.phase = 'Non-Combat';
  const players = structuredClone(game.players);
  saveArenaSession({ kind: 'practice', seat: 0, game });
  const restored = readArenaSession();
  assert.equal(restored.game.phase, 'Planning');
  assert.deepEqual(restored.game.players, players);
  act(restored.game, 0, { type: 'phase' });
  assert.equal(restored.game.phase, 'Power Up');
});
test('invalid or unavailable storage never prevents entering the Arena', t => {
  const values = storage(t);
  for (const invalid of ['{', '{"version":2}', JSON.stringify({ version: 1, kind: 'room', room: '../other' }),
    JSON.stringify({ version: 1, kind: 'practice', seat: 0, game: { ruleset: 'score-dbz-v1', players: [] } })]) {
    values.set('score-arena-session-v1', invalid); assert.equal(readArenaSession(), null);
  }
  globalThis.sessionStorage = { getItem() { throw Error('blocked'); }, setItem() { throw Error('full'); }, removeItem() { throw Error('blocked'); } };
  assert.equal(readArenaSession(), null); assert.equal(saveArenaSession({ kind: 'room', room: 'a'.repeat(32) }), false);
  assert.doesNotThrow(clearArenaSession);
});


test('practice learns once at resolution, remembers only three numbers and forgets over rematches',t=>{
  const values=storage(t),game=practice();
  game.format='expanded';game.computerSeat=1;
  const initial=practiceTendencies('expanded');
  const attack={type:'physical',owner:0,masked:true};
  const result={owner:1,version:18,blocked:false};
  assert.equal(observeCombat(initial,attack,result,19),initial);
  assert.equal(observeCombat(initial,attack,null,18),initial);
  assert.equal(observeCombat(initial,attack,{...result,owner:0},18),initial);
  const first=observeCombat(initial,attack,result,18);
  assert.deepEqual(first,{physicalBias:.25,physicalStops:0,energyStops:0});
  const stop={owner:0,version:19,blocked:true};
  const energy={type:'energy',owner:1};
  for(const flag of ['focused','unstoppable'])assert.deepEqual(observeCombat(first,{...energy,[flag]:true},stop,19),first);
  game.computerMemory=observeCombat(first,energy,stop,19);
  assert.equal(game.computerMemory.energyStops,.25);
  assert.ok(!('computerMemory' in view(game,1)));
  assert.ok(saveArenaSession({kind:'practice',seat:0,game}));
  assert.deepEqual(readArenaSession().game.computerMemory,game.computerMemory);
  clearArenaSession();
  finishPractice(game);
  finishPractice({...game,status:'finished',computerSeat:undefined});
  assert.equal(values.size,0);
  game.status='finished';
  game.computerMemory.extra='never store this';
  finishPractice(game);
  assert.equal(values.size,1);
  assert.deepEqual(JSON.parse([...values.values()][0]),{physicalBias:.125,physicalStops:0,energyStops:.125});
  assert.equal(practiceTendencies('expanded').energyStops,.125);
  assert.deepEqual(practiceTendencies('gt'),initial);
  const [key]=values.keys();
  values.set(key,'invalid');
  assert.deepEqual(practiceTendencies('expanded'),initial);
  values.set(key,'{"energyStops":65,"physicalBias":"bad"}');
  assert.deepEqual(practiceTendencies('expanded'),{...initial,energyStops:1});
  globalThis.sessionStorage=null;
  assert.deepEqual(practiceTendencies('expanded'),initial);
  assert.doesNotThrow(()=>finishPractice(game));
});

const ticket = crypto.randomUUID();
const memory = {physicalBias:1, physicalStops:0, energyStops:-.4};
const counts = {physical:1,energy:0,physicalFaced:0,physicalBlocked:0,energyFaced:1,energyBlocked:1};

function computerPractice(format='expanded') {
  const game = newGame(format);
  game.computerSeat = 1;
  for (const seat of [0,1]) {
    addPlayer(game,String(seat),seat ? 'Computer' : 'Player');
    act(game,seat,{type:'load',deck:playtestDeck(!!seat)});
  }
  act(game,0,{type:'start'});
  for (const seat of [0,1]) act(game,seat,{type:'ready'});
  game.practiceLearning = {ticket,memory};
  return game;
}
function give(game,seat,id) {
  const card = {...catalog.find(c=>c.id===id),uid:crypto.randomUUID()};
  game.players[seat].zones.hand.push(card);
  return card.uid;
}

test('the shared estimate changes the opening defense choice before any local observations',()=>{
  const game = computerPractice('z');
  Object.assign(game,{phase:'Discard',turn:1,combatActor:1});
  game.players[0].level=3;
  const physical = give(game,1,'saiyan-054-red-knee-strike');
  const energy = give(game,1,'saiyan-072-black-axe-heel-kick');
  act(game,1,{type:'turnAction',expectedVersion:game.version});
  function kept(physicalBias) {
    const g = structuredClone(game);
    g.practiceLearning.memory.physicalBias = physicalBias;
    act(g,1,computerActions(view(g,1),1,decisionMemory(g))[0]);
    return g.players[1].zones.hand.map(c=>c.uid);
  }
  assert.deepEqual(kept(.56),[physical]);
  assert.deepEqual(kept(-.56),[energy]);
});

test('local observations fade only the relevant shared signal, survive refresh and track Undo',()=>{
  const g = computerPractice();
  Object.assign(g,{phase:'Combat',turn:0,combatActor:0});
  const uid = give(g,0,'saiyan-006-red-lunge-punch');
  act(g,0,{type:'attack',from:'hand',uid});
  const attack = view(g,1).pendingAttack;
  act(g,1,{type:'respond',choice:'take',attackVersion:attack.version});
  observePractice(g,attack,true);
  assert.equal(g.practiceCounts.physical,1);
  assert.equal(g.computerMemory.physicalBias,.25);
  assert.deepEqual(decisionMemory(g),{physicalBias:.625,physicalStops:0,energyStops:-.2});
  const restored = JSON.parse(JSON.stringify(g));
  assert.deepEqual(decisionMemory(restored),decisionMemory(g));
  for (const seat of [0,1]) {
    const state = view(restored,seat);
    assert.equal(state.practiceLearning,undefined);
    assert.equal(state.practiceCounts,undefined);
  }
  act(restored,1,{type:'undo'});
  assert.equal(restored.practiceCounts,undefined);
  assert.deepEqual(restored.practiceLearning,{ticket,memory});
  assert.equal(decisionMemory(restored).physicalBias,.5);
});

test('manual control during a multi-step attack cannot feed either learning path',()=>{
  const attack = {owner:1,type:'energy'};
  const g = {pendingAttack:attack,version:4};
  observePractice(g,attack,false);
  delete g.pendingAttack;
  g.lastDamage = {owner:0,blocked:true,version:++g.version};
  observePractice(g,attack,true);
  assert.equal(g.practiceCounts,undefined);
  assert.equal(g.computerMemory,undefined);
  g.lastDamage.version = ++g.version;
  observePractice(g,attack,true);
  assert.equal(g.practiceCounts.energyFaced,1);
  assert.equal(g.practiceCounts.energyBlocked,1);
  assert.equal(g.computerMemory.energyStops,.25);
});

test('practice uploads only bounded counters and public battle codes, with no hand or chat fields',async t=>{
  const calls = [];
  t.mock.method(globalThis,'fetch',async (path,options)=>{
    calls.push({path,...options,body:JSON.parse(options.body)});
    return Response.json({ticket,memory:{...memory,extra:'discard'}});
  });
  const g = computerPractice();
  g.practiceLearning = await startPracticeLearning(g.format);
  assert.deepEqual(g.practiceLearning,{ticket,memory});
  g.practiceCounts = {...counts,extra:'private'};
  await sharePractice(g);
  g.status='finished';
  await sharePractice({...g,computerSeat:undefined});
  await sharePractice({...g,practiceCounts:undefined});
  await sharePractice({...g,practiceCounts:{...counts,energy:{name:'Private'}}});
  await sharePractice({...g,practiceLearning:undefined});
  await sharePractice(g);
  assert.equal(calls.length,2);
  for (const request of calls) {
    assert.equal(request.method,'POST');
    assert.equal(request.credentials,'omit');
    assert.equal(request.referrerPolicy,'no-referrer');
    assert.equal(request.redirect,'error');
  }
  assert.equal(calls[0].path,'/api/arena-learning/start');
  assert.deepEqual(calls[0].body,{format:'expanded'});
  assert.equal(calls[1].path,'/api/arena-learning/finish');
  assert.deepEqual(calls[1].body,{ticket,counts});
  assert.equal(calls[1].keepalive,true);
  g.practiceCounts.choices = {...counts,hand:['secret']};
  g.practiceCounts.battle = '0617';
  await sharePractice(g);
  assert.deepEqual(calls[2].body,{ticket,counts:{...counts,choices:counts,battle:'0617'}});
  g.practiceCounts.battle = 'name: private chat';
  await sharePractice(g);
  assert.deepEqual(calls[3].body,{ticket,counts:{...counts,choices:counts}});
});

test('voluntary block history influences a close call but never overrides survival',()=>{
  const game=computerPractice('z');
  Object.assign(game,{phase:'Combat',turn:0,combatActor:0});
  game.players[0].sensei=null;
  game.players[1].stages=5;
  const uid=give(game,0,'frieza-083-black-right-cross');
  give(game,0,'frieza-005-red-energy-disk');
  give(game,1,'saiyan-060-blue-one-arm-shoulder-throw');
  act(game,0,{type:'attack',from:'hand',uid});
  const choose=physicalBlockChoice=>{
    game.practiceLearning.memory={physicalBlockChoice};
    return computerActions(view(game,1),1,decisionMemory(game))[0].choice;
  };
  assert.equal(choose(-.99),'take');
  assert.equal(choose(.99),'card');
  game.players[1].stages=0;
  game.players[1].zones.deck.length=1;
  assert.equal(choose(-.99),'card');
});

test('network failures and malformed replies leave the existing local behavior intact',async t=>{
  const offline = t.mock.method(globalThis,'fetch',async ()=>{ throw Error('offline'); });
  assert.equal(await startPracticeLearning('gt'),null);
  assert.deepEqual(decisionMemory({computerMemory:memory}),memory);
  await sharePractice({status:'finished',computerSeat:1,practiceLearning:{ticket,memory},practiceCounts:counts});
  offline.mock.mockImplementation(async ()=>Response.json({ticket:'broken',memory}));
  assert.equal(await startPracticeLearning('z'),null);
  offline.mock.mockImplementation(async ()=>new Response('',{status:503}));
  assert.equal(await startPracticeLearning('expanded'),null);
});

function handChoiceGame() {
  const g = computerPractice('z');
  Object.assign(g,{phase:'Combat',turn:1,combatActor:1});
  g.players[1].stages = 3;
  return g;
}
function chooseFromHand(g,seat,action) {
  act(g,seat,action);
  g.practiceCounts = observeHandChoice(g.practiceCounts,g,seat,action);
  return g.practiceCounts;
}
function expectedChoices(changes) {
  const empty = {physical:0,energy:0,physicalFaced:0,physicalBlocked:0,energyFaced:0,energyBlocked:0};
  return {...empty,choices:{...empty,...changes}};
}

test('both hand attack types are legal before payment, and Undo removes the choice',()=>{
  const g = handChoiceGame();
  const physical = give(g,1,'saiyan-027-tiens-physical-attack');
  const energy = give(g,1,'frieza-005-red-energy-disk');
  const first = chooseFromHand(g,1,{type:'play',uid:energy});
  assert.equal(g.players[1].stages,0);
  assert.deepEqual(first,expectedChoices({energy:1}));
  for (const seat of [0,1]) assert.equal(view(g,seat).practiceCounts,undefined);
  assert.equal(chooseFromHand(g,1,{type:'undo'}),undefined);
  assert.deepEqual(chooseFromHand(g,1,{type:'attack',from:'hand',uid:physical}),expectedChoices({physical:1}));
});

test('an unaffordable attack, another physical attack or a locked follow-up offers no attack type choice',()=>{
  for (const alternative of ['frieza-005-red-energy-disk','saiyan-006-red-lunge-punch','trunks-070-orange-resistance']) {
    const g = handChoiceGame();
    g.players[1].stages = 2;
    const uid = give(g,1,'saiyan-027-tiens-physical-attack');
    give(g,1,alternative);
    assert.equal(chooseFromHand(g,1,{type:'attack',from:'hand',uid}),undefined,alternative);
  }
});

test('taking a hit or choosing a legal hand block records only counters and preserves earlier choices',()=>{
  const g = handChoiceGame();
  const uid = give(g,1,'saiyan-027-tiens-physical-attack');
  give(g,1,'frieza-005-red-energy-disk');
  const block = give(g,0,'saiyan-054-red-knee-strike');
  const first = chooseFromHand(g,1,{type:'attack',from:'hand',uid});
  const respond = reply => chooseFromHand(g,0,{type:'respond',attackVersion:g.pendingAttack.version,...reply});
  assert.deepEqual(respond({choice:'take'}),expectedChoices({physical:1,physicalFaced:1}));
  assert.deepEqual(first,expectedChoices({physical:1}));
  assert.deepEqual(chooseFromHand(g,0,{type:'undo'}),first);
  assert.deepEqual(respond({choice:'card',from:'hand',uid:block}),
    expectedChoices({physical:1,physicalFaced:1,physicalBlocked:1}));
});

test('wrong-type blocks, Final Physical lockout, passive stops and manual rulings do not teach a block preference',()=>{
  for (const mode of ['wrong type','locked','passive','manual']) {
    const g = handChoiceGame(), player = g.players[0];
    give(g,0,mode==='wrong type' ? 'saiyan-054-red-knee-strike' : 'saiyan-072-black-axe-heel-kick');
    if (mode==='locked') player.finalPhysicalUsed = true;
    if (mode==='passive') player.cardEffects = {uses:{},modifiers:[],floatingStops:[
      {combat:g.combatId ?? g.turnNumber,attackType:'energy',uid:'stop',name:'Earlier defense'}
    ]};
    act(g,1,{type:'attack',from:'hand',uid:give(g,1,'frieza-005-red-energy-disk')});
    const action = {type:'respond',attackVersion:g.pendingAttack.version,choice:mode==='manual' ? 'manual' : 'take'};
    assert.equal(chooseFromHand(g,0,action),undefined,mode);
    if (mode==='passive') assert.equal(g.lastDamage.blocked,true);
  }
});

test('an Endurance prompt does not count the same decision to take an energy attack twice',()=>{
  const g = handChoiceGame(), zones = g.players[0].zones;
  give(g,0,'saiyan-072-black-axe-heel-kick');
  give(g,0,'cell-games-034-black-double-attack-drill');
  zones.deck.unshift(zones.hand.pop());
  act(g,1,{type:'attack',from:'hand',uid:give(g,1,'frieza-005-red-energy-disk')});
  const respond = choice => chooseFromHand(g,0,{type:'respond',attackVersion:g.pendingAttack.version,choice});
  const first = respond('take');
  assert.deepEqual(first,expectedChoices({energyFaced:1}));
  assert.equal(g.pendingAttack.endurance.value,2);
  assert.equal(respond('endurance'),first);
});

const tableCard = id => ({...catalog.find(c=>c.id===id),uid:crypto.randomUUID()});
const drillId = 'cell-100-speaking-with-the-king-drill';
const setupId = 'frieza-p4-dragon-s-glare';
function tableGame(phase, seat = 0) {
  const game = computerPractice('z');
  Object.assign(game,{phase,turn:seat});
  if (phase === 'Combat') game.combatActor = seat;
  return game;
}
function chooseAtTable(game, seat, action) {
  act(game,seat,action);
  game.learningCounts = observeTableChoice(game.learningCounts,game,seat,action);
  return game.learningCounts?.table;
}

test('Planning compares two legal placements against the visible opposing board and respects Undo',()=>{
  const g = tableGame('Planning'), opponent = g.players[1];
  const drill = give(g,0,drillId), setup = give(g,0,setupId);
  opponent.zones.drills = [tableCard(drillId)];
  opponent.zones.noncombat = [{...tableCard(setupId),faceDown:true}];
  assert.equal(tableState(opponent,g),1);
  assert.deepEqual(chooseAtTable(g,0,{type:'play',uid:drill}),['2','']);
  for (const seat of [0,1]) assert.equal(view(g,seat).learningCounts,undefined);
  assert.equal(chooseAtTable(g,0,{type:'undo'}),undefined);
  assert.deepEqual(chooseAtTable(g,0,{type:'play',uid:setup}),['3','']);
  assert.deepEqual(chooseAtTable(g,0,{type:'play',uid:drill}),['3','']);
  assert.equal(g.players[0].zones.hand.length,0);
});

test('a planning choice excludes a Drill that is forbidden by a public effect',()=>{
  const g = tableGame('Planning');
  give(g,0,drillId);
  const setup = give(g,0,setupId);
  g.players[1].zones.drills = [{...tableCard('cell-games-111-caught-off-guard-drill'),namedCard:tableCard(drillId).name}];
  assert.equal(chooseAtTable(g,0,{type:'play',uid:setup}),undefined);
});

test('only a voluntary Combat declaration or pass counts against the acting player’s own board',()=>{
  for (const combat of [true,false]) {
    const g = tableGame('Declare',1), player = g.players[1];
    player.zones.drills = [{...tableCard(drillId),blankTurn:g.turnNumber}];
    player.zones.noncombat = [tableCard(setupId)];
    assert.equal(tableState(player,g),2);
    assert.deepEqual(chooseAtTable(g,1,{type:'turnAction',combat,expectedVersion:g.version}),['',combat?'c':'d']);
  }
  for (const rule of ['forcedDeclarationTurn','fieldPlayedTurn','longJourneyTurns']) {
    const g = tableGame('Declare');
    if (rule === 'longJourneyTurns') g.players[0].cardEffects = {longJourneyTurns:1,uses:{},modifiers:[]};
    else g[rule] = g.turnNumber;
    const action = {type:'turnAction',combat:rule === 'forcedDeclarationTurn',expectedVersion:g.version};
    assert.equal(chooseAtTable(g,0,action),undefined,rule);
  }
});

test('only usable Drill and Setup powers compete in the current Attack Phase',()=>{
  for (const from of ['drills','noncombat']) {
    const g = tableGame('Combat'), [player,other] = g.players;
    g.combatActor = 1;
    for (const p of [player,other]) {
      p.zones.drills = [tableCard(drillId)];
      p.zones.noncombat = [tableCard(setupId)];
    }
    const action = {type:'usePower',from,key:'card',uid:other.zones[from][0].uid,previousUse:0};
    const prior = ['0','h'.repeat(64)];
    g.learningCounts = {...counts,table:prior};
    assert.deepEqual(chooseAtTable(g,1,action),['0','h'.repeat(63)+(from==='drills'?'m':'n')]);
    assert.deepEqual(prior,['0','h'.repeat(64)]);
    assert.deepEqual(chooseAtTable(g,1,{type:'undo'}),['0','h'.repeat(64)]);
  }
  for (const id of ['frieza-065-red-energy-defense-drill','saiyan-126-orange-lifting-drill']) {
    const g = tableGame('Combat'), p = g.players[1];
    g.combatActor = 1;
    p.zones.drills = [tableCard(id)]; // A passive Drill or a power restricted to its owner's turn.
    p.zones.noncombat = [tableCard(setupId)];
    const action = {type:'usePower',from:'noncombat',key:'card',uid:p.zones.noncombat[0].uid,previousUse:0};
    assert.equal(chooseAtTable(g,1,action),undefined,id);
  }
  // Ending combat has separate urgency rules and never competes for this preference.
  const game = tableGame('Combat'), {zones} = game.players[0];
  zones.drills = [tableCard(drillId)];
  zones.noncombat = [tableCard('trunks-135-namek-dragon-ball-wish')];
  assert.equal(chooseAtTable(game,0,{type:'usePower',from:'drills',key:'card',
    uid:zones.drills[0].uid,previousUse:0}),undefined);
});

test('Playtest sends only the result-weighted human table vote and keeps current choices out of its decisions',async t=>{
  const g = tableGame('Planning');
  const drill = give(g,0,drillId);
  give(g,0,setupId);
  const action = {type:'play',uid:drill};
  act(g,0,action);
  observePractice(g,null,false,0,action);
  assert.equal(g.practiceCounts,undefined);
  observePractice(g,null,true,0,action);
  assert.deepEqual(g.practiceCounts.table,['0','']);
  assert.deepEqual(decisionMemory(g),decisionMemory({...g,practiceCounts:undefined}));
  act(g,1,{type:'concede'});
  const bodies = [];
  t.mock.method(globalThis,'fetch',async (_,options)=>{bodies.push(JSON.parse(options.body));});
  await sharePractice(g);
  assert.equal(bodies.length,1);
  assert.deepEqual(bodies[0].counts.table,[100,...Array(11).fill(null)]);
});
