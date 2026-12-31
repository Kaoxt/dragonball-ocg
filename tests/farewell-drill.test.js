import test from 'node:test';
import assert from 'node:assert/strict';
import {act, addPlayer, newGame, view} from '../public/game.js';
import {practiceDeck} from '../public/practice-deck.js';
import {cardRules, compileCard} from '../public/card-rules.js';
import {cardHandLimit, cardPurBonus} from '../public/card-effects.js';
import {computerActions} from '../public/arena-computer.js';

const id='super-17-op33-farewell-drill';
const drill=c=>c.id===id;
function match({seat=0,side=false,swap=false,format='expanded',duplicate=false}={}) {
  const g=newGame(format);
  for(const i of [0,1]){
    addPlayer(g,'secret-'+i,'Player '+i);
    const deck=practiceDeck(!!i);
    if(i===seat){
      if(!side)deck.cards.push({id});
      if(side||duplicate)deck.senseiDeck=[{id}];
    }
    act(g,i,{type:'load',deck});
  }
  act(g,0,{type:'start'});
  if(swap)act(g,seat,{type:'senseiSwap',uids:[g.players[seat].zones.senseiDeck[0].uid]});
  for(const i of [0,1])act(g,i,{type:'ready'});
  return g;
}
const answer=(g,value)=>act(g,g.pendingPower.seat,{type:'powerChoice',id:g.pendingPower.id,values:[value]});
const step=g=>act(g,g.turn,{type:'turnAction',expectedVersion:g.version});

test('OP33 offers a private pregame choice and declining leaves the deck untouched',()=>{
  const g=match(),zones=g.players[0].zones;
  const before=zones.deck.map(c=>c.uid);
  assert.match(cardRules({id}),/start the game with Farewell Drill in play/);
  assert.deepEqual(compileCard({id}).warnings,[]);
  assert.equal(view(g,0).pendingPower.sourceName,'Farewell Drill');
  assert.equal(view(g,1).pendingPower.sourceName,'Life Deck');
  assert.equal(view(g,1).pendingPower.options,undefined);
  assert.doesNotMatch(JSON.stringify(view(g,1)),/farewell[- ]drill/i);
  answer(g,'no');
  assert.ok(!g.pendingPower);
  assert.deepEqual(zones.deck.map(c=>c.uid),before);
  assert.doesNotMatch(JSON.stringify(view(g,1)),/farewell[- ]drill/i);
  assert.equal(zones.drills.length,0);
  assert.equal(cardHandLimit(g,0),2);
  assert.equal(cardPurBonus(g,0),0);
  // Declining setup does not prevent playing the same copy later.
  g.phase='Planning';
  const [card]=zones.deck.splice(zones.deck.findIndex(drill),1);
  zones.hand.push(card);
  act(g,0,{type:'play',uid:card.uid});
  assert.equal(cardHandLimit(g,0),3);
  assert.equal(cardPurBonus(g,0),3);
});

test('OP33 checks the post-swap Life Deck, the one-copy limit and Expanded eligibility',()=>{
  assert.ok(!match({side:true}).pendingPower);
  assert.throws(()=>match({duplicate:true}),/limited to one/);
  assert.throws(()=>match({format:'z'}),/eligible|Expanded/);
  const g=match({side:true,swap:true,seat:1});
  const zones=g.players[1].zones,ids=new Set(zones.deck.map(c=>c.uid));
  const [action]=computerActions(view(g,1),1);
  assert.deepEqual(action.values,['yes']);
  act(g,1,action);
  assert.ok(!g.pendingPower);
  assert.equal(zones.drills.filter(drill).length,1);
  assert.equal(zones.deck.length,ids.size-1);
  assert.ok(!zones.deck.some(c=>drill(c)||ids.has(c.uid)));
  assert.ok(!zones.senseiDeck.some(drill));
  assert.throws(()=>act(g,1,action));
  assert.equal(zones.drills.filter(drill).length,1);
});

test('OP33 boosts only its MP and hand limit while active and recovers the bottom discard on its own turn',()=>{
  const g=match(),p=g.players[0],zones=p.zones;
  answer(g,'yes');
  const [card]=zones.drills;
  assert.equal(view(g,1).players[0].zones.drills[0].id,id);
  assert.equal(cardPurBonus(g,0,p.personalities[1]),0);
  assert.equal(cardPurBonus(g,1),0);
  assert.equal(cardHandLimit(g,1),2);
  card.faceDown=true;
  assert.equal(cardPurBonus(g,0),0);
  assert.equal(cardHandLimit(g,0),2);
  card.faceDown=false;
  p.stages=0;
  g.phase='Power Up';
  step(g);
  assert.equal(p.stages,p.personalities[0].pur+3);
  zones.hand.push(...zones.deck.splice(0,3));
  const [bottom,top]=zones.deck.splice(0,2);
  zones.discard.push(bottom,top);
  g.phase='Discard';
  g.combatDeclared=true;
  step(g);
  assert.equal(g.turn,1);
  assert.equal(zones.hand.length,3);
  assert.equal(zones.deck.at(-1),bottom);
  assert.deepEqual(zones.discard,[top]);
  g.phase='Discard';
  g.combatDeclared=true;
  step(g);
  assert.equal(g.turn,0);
  assert.deepEqual(zones.discard,[top]);
});
