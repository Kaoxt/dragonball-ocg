import {assess, count, mp} from './arena-computer-plan.js?v=20270102-trunks-pausing';
import {powerChoice} from './arena-computer-choices.js?v=20270102-trunks-pausing';
import {defenseActions} from './arena-computer-defense.js?v=20270102-trunks-pausing';
import {protectedDrills} from './table-powers.js?v=20270102-trunks-pausing';
import {attackPower, cardPlayPlan, combatCardsIn, defensePower} from './card-play.js?v=20270101-crd';
import {availableCards} from './arena-availability.js?v=20270102-trunks-pausing';
import {decisionSeat} from './arena-turn-flow.js?v=20270101-turn-ink';
import {compileCard} from './card-rules.js?v=20270102-trunks-pausing';
import {requiresManualEffect, tableState} from './arena-table-learning.js?v=20270102-trunks-pausing';

const permanentZones = new Set(['allies', 'noncombat', 'drills', 'dragonballs', 'location']);

const isBlock = card => ['physical', 'energy'].some(type => defensePower(card, 'hand', {type})?.outcome === 'blocked');

function tablePreference(memory, offset, player, game) {
  const value = memory?.table?.[offset + tableState(player,game)];
  return Number.isFinite(value) ? Math.max(-1,Math.min(1,value)) : 0;
}

function tablePowers(player, timing) {
  const actions = [];
  for (const from of ['mastery', 'sensei']) {
    const plan = player[from + 'Power'];
    for (const power of plan?.actions || []) {
      if (power.when === timing && !power.reason) actions.push({type:'usePower', from, key:power.key,
        uid:player[from].uid, previousUse:power.previousUse, costUid:plan.costUid});
    }
  }
  return actions;
}

function discardAttack(game, seat, keepValue) {
  const option = game.handAttackOption;
  if (!option || !(option.stages > 0 || option.life > 0)) return;
  const hand = game.players[seat].zones.hand, opponent = game.players[1-seat];
  const lethal = option.life >= opponent.zones.deck.count;
  // An ordinary pass can be followed by more attacks. Give up defenses only
  // for a potential win, an empty opposing hand or a committed opponent.
  if (option.final && !lethal && !opponent.finalPhysicalUsed &&
      (opponent.zones.hand.count ?? opponent.zones.hand.length) > 0) return;
  const cost = [...hand].sort((a,b) => keepValue(a) - keepValue(b))[0];
  if (!cost || !lethal && (cardPlayPlan(cost)?.to === 'dragonballs' ||
      isBlock(cost) && !opponent.finalPhysicalUsed)) return;
  const exposed=opponent.finalPhysicalUsed || !count(opponent.zones.hand);
  const clearWin=lethal && exposed && defensePower(mp(opponent),'mp',{type:'physical'})?.outcome!=='blocked';
  return {score:clearWin ? 55 : lethal ? 9 : 1, clearWin, action:{type:option.final ? 'finalPhysicalAttack' : 'berserkAttack',
    uid:cost.uid, expectedVersion:game.version}};
}

// Entering hands the other player up to three cards. Compare the actual hand,
// available stages, entry powers and public board to the cost of that draw.
function wantsCombat(game,seat,plan,memory) {
  if (game.forceDeclaration) return true;
  if (game.combatSkipReason) return false;
  const player = game.players[seat], other = game.players[1-seat];
  const budget = game.phase==='Planning' ? plan.afterPowerUp : player.stages;
  // Preview the opening Attack Phase with the same legality checks as the
  // table. Hidden piles supply only their lengths for cost and condition checks.
  const players = game.players.map((p,i)=>({...p, stages:i===seat ? budget : p.stages,
    zones:{...p.zones, deck:{length:count(p.zones.deck)},
      hand:i===seat ? p.zones.hand : {length:count(p.zones.hand)}}}));
  const legal = new Set(availableCards({...game,players,phase:'Combat',combatActor:seat},seat));
  const attacks = [];
  let pressure = 0, guards = 0;
  const red = player.masteryPower;
  if (red?.costUid && !player.masteryDisabled) pressure += plan.angerValue(red.gain);
  for (const from of ['hand','mp','noncombat','drills']) {
    for (const card of combatCardsIn(player,from)) {
      if (card.faceDown) continue;
      const program = compileCard(card);
      if (from!=='hand') pressure += Math.max(0,plan.effectValue(program.entry.filter(op=>!op.entryRole ||
        /attacker|active player/.test(op.entryRole))));
      const attack = attackPower(card,from);
      const usable = legal.has(from+':'+card.uid);
      if (attack && !requiresManualEffect(game,seat,card,from,true)) {
        if (!usable) continue;
        const {damage,cost,life} = plan.attackInfo(card,from,attack);
        if (cost>budget) continue;
        const value = damage + plan.effectValue(program.immediate) + plan.effectValue(program.hit)*.5;
        // The defender draws before attacks. Stage loss alone cannot end a game.
        if (value>=90 || (life>0 && life>=other.zones.deck.count-3)) return true;
        attacks.push({value,cost});
      } else if (from==='hand' && isBlock(card)) guards++;
      else if (usable && (from!=='hand' || !permanentZones.has(cardPlayPlan(card)?.to)) &&
          !program.planningOnly && !program.warnings.length)
        pressure += Math.max(0,plan.effectValue(program.immediate));
    }
  }
  let left = budget;
  for (const attack of attacks.sort((a,b)=>b.value-a.value)) {
    if (attack.cost>left) continue;
    left -= attack.cost;
    pressure += attack.value;
  }
  if (pressure>=90 || other.zones.deck.count<=3) return true;
  if (!attacks.length && pressure<4) return false;
  const risk = Math.min(3,count(other.zones.hand)) + (player.zones.deck.count<=6 ? 2 : 0);
  // A past decision on a similar board can tip a close call only if we
  // have a worthwhile attack. Forced decisions and finishers return above.
  const adjustment = attacks.some(a=>a.value>0) ? .75 * tablePreference(memory,4,player,game) : 0;
  return pressure + Math.min(guards,2)*1.6 + adjustment >= 5 + risk;
}

function planning(game,seat,options,plan,step,memory) {
  const p=game.players[seat], q=game.players[1-seat];
  const combat=wantsCombat(game,seat,plan,memory);
  const plays=[];
  for (const {from,card} of options) {
    const to=cardPlayPlan(card)?.to;
    if (from==='hand' && permanentZones.has(to)) {
      // A field ends our chance to enter combat. Empty the hand of other
      // permanents before a Dragon Ball that draws up to a fixed hand size.
      if (to==='location' && (combat || p.zones.location.length)) continue;
      const score = to==='location' ? 1 : to==='dragonballs' ? 3 : 6;
      plays.push({score,zone:to,action:{type:'play',uid:card.uid}});
    } else if (from==='noncombat' && !requiresManualEffect(game,seat,card,from)) {
      const program=compileCard(card);
      if (combat && program.immediate.some(op=>op.op==='skipNextCombat')) continue;
      plays.push({score:4,action:{type:'usePower',from,uid:card.uid,key:'card',previousUse:card.lastPowerVersion||0}});
    }
  }
  for (const action of [...tablePowers(p,'planning'),...tablePowers(p,'anyPlanning')]) {
    // Reserve limited-use powers until their targets or resources matter.
    if (action.key==='north-kai' && (!combat || !plan.useNorthKai())) continue;
    if (action.key==='east-kai' && mp(p).maxStages-plan.afterPowerUp<3) continue;
    if (action.key==='supreme-kai' && p.zones.discard.length<5 && p.zones.deck.count>6) continue;
    if (action.key==='eternal-dragon' && !p.zones.discard.some(c=>cardPlayPlan(c)?.to==='allies')) continue;
    plays.push({score:2,action});
  }
  return [...ranked(plays,tablePreference(memory,0,q,game)),step];
}

function ranked(plays, drillPreference) {
  plays.sort((a,b)=>b.score-a.score);
  if (!drillPreference) return plays.map(p=>p.action);
  // Reorder only the eligible Drill and Setup slots, keeping attacks,
  // finishers and all other plays at their original priority.
  const eligible = play => play.zone==='drills' || play.zone==='noncombat';
  const table = plays.filter(eligible);
  const value = play => play.score + (play.zone==='drills' ? .35 : -.35)*drillPreference;
  table.sort((a,b)=>value(b)-value(a));
  let index = 0;
  return plays.map(play=>(eligible(play) ? table[index++] : play).action);
}

function attackCandidate(game,seat,plan,card,from,attack) {
  const other=game.players[1-seat], program=compileCard(card);
  const info=plan.attackInfo(card,from,attack);
  // Don't burn an ordinary hand attack on a visible passive reduction.
  // An anger gain, a HIT effect or another attack can still justify playing it.
  if (from==='hand' && info.exact && !info.damage && !program.remain &&
      !program.immediate.length && !program.hit.length) return null;
  const performer=from==='allies' ? card : plan.actor;
  const immediate=plan.effectValue(program.immediate,performer);
  const hit=plan.effectValue(program.hit,performer);
  // Visible blocks and reductions are threats, not certainties. Never infer
  // a private card from a hand count or peek through an unrevealed hand.
  const knownDefense = !other.finalPhysicalUsed && !attack.unstoppable &&
    [defensePower(plan.defender,plan.defender===mp(other)?'mp':'allies',attack),
      ...(Array.isArray(other.zones.hand) ? other.zones.hand.map(c=>defensePower(c,'hand',attack)) : [])];
  const blocked = knownDefense && knownDefense.some(d=>d?.outcome==='blocked');
  const reduced = knownDefense && knownDefense.some(d=>d?.outcome==='reduced');
  const exposed = other.finalPhysicalUsed || count(other.zones.hand)===0;
  const chance = blocked ? .24 : exposed || attack.unstoppable ? 1 : attack.focused ? .9 :
    Array.isArray(other.zones.hand) ? .72 : plan.expectedHit(attack.type);
  const damage=info.damage*(reduced ? .7 : 1);
  let score = 3 + immediate + chance*(damage+hit) - info.cost*.28;
  if (info.lethal && !blocked) score += exposed || attack.unstoppable ? 55 : 24;
  if (from==='mp') score += .6; // use renewable attacks before spending cards
  if (from==='combat' || program.remain) score += 1;
  return {...info, score, action:{type:'attack',from,uid:card.uid,previousUse:card.lastCombatUse||0}};
}

// Look one attack ahead. Price the best follow-up still affordable after this
// attack, including physical stages which will overflow on the second hit.
function sequence(attacks,plan,other) {
  const stages=other.controlledAlly ? plan.defender.stages : other.stages;
  for (const first of attacks) {
    let best=0;
    for (const next of attacks) {
      if (next===first || next.cost+first.cost>plan.stages) continue;
      const overflow=Math.max(0,next.stageDamage+first.stageDamage-stages);
      best=Math.max(best,Math.min(12,next.score)+overflow*.55);
    }
    first.followUp=best*.45;
  }
  for (const attack of attacks) attack.score+=attack.followUp;
}

function combatActions(game,seat,options,plan,memory) {
  const p=game.players[seat], other=game.players[1-seat];
  const attacks=[], plays=[];
  const add=(score,action)=>{if (score>0) plays.push({score,action,zone:action.key==='card' ? action.from : undefined});};
  for (const {from,card} of options) {
    if (from==='mastery' || from==='sensei') continue;
    const fields={from,uid:card.uid}, available=p.cardPowers[card.uid];
    const attack=attackPower(card,from), program=compileCard(card);
    // An Ally can be highlighted for control alone. Only switch to a stronger
    // controller at the ordinary threshold, where control persists after use.
    const control=available?.actions.find(a=>a.key==='control' && !a.reason);
    if (control && p.stages<=1 && card.stages>plan.stages)
      add(7+card.stages,{type:'usePower',...fields,key:'control',previousUse:control.previousUse});
    if (attack) {
      const alternative=available?.actions.find(a=>a.insteadOfAttack && !a.reason);
      if (alternative) {
        const value=plan.effectValue(program.insteadOfAttack);
        add(2+value*(p.zones.deck.count<=6 ? 4 : 1),
          {type:'usePower',...fields,key:alternative.key,previousUse:alternative.previousUse});
        if (available.attackReason) continue;
      }
      if (requiresManualEffect(game,seat,card,from,true)) continue;
      const candidate=attackCandidate(game,seat,plan,card,from,attack);
      if (candidate && (from!=='allies' || (!available?.attackReason && candidate.cost<=card.stages)))
        attacks.push(candidate);
      continue;
    }
    const benefit=plan.effectValue(program.immediate);
    const ends=program.immediate.some(op=>op.op==='endCombat');
    const score=ends ? 0 : 3+benefit;
    if (from==='hand') {
      if (permanentZones.has(cardPlayPlan(card)?.to)) add(6,{type:'play',...fields});
      else if (!isBlock(card) && !requiresManualEffect(game,seat,card,from)) {
        if (ends) plays.push({ends:true,score:0,action:{type:'play',...fields}});
        else add(score,{type:'play',...fields});
      }
      continue;
    }
    for (const power of available?.actions || []) {
      if (power.reason || power.key==='control') continue;
      const action={type:'usePower',...fields,key:power.key,previousUse:power.previousUse};
      if (power.key==='endBallCombat' ||
          (!available.exceptions.length && !requiresManualEffect(game,seat,card,from))) {
        if (power.key==='endBallCombat' || ends) plays.push({ends:true,score:0,action});
        else add(score,action);
      }
    }
  }
  sequence(attacks,plan,other);
  plays.push(...attacks.filter(a=>a.score>0));
  for (const action of tablePowers(p,'attack')) {
    let score=5;
    if (action.key==='red-trunks') {
      const gain=plan.angerValue(p.masteryPower.gain);
      if (gain<=0) continue;
      score=2+gain;
    }
    if (action.key==='west-kai' || action.key==='blue-destruction') {
      const drills=other.zones.drills.filter(c=>!protectedDrills(game,1-seat,c));
      if (!drills.length && (action.key==='west-kai' || !other.zones.noncombat.length)) continue;
      score=7+drills.length;
    }
    if (action.key==='black-cell') {
      if (!count(other.zones.hand)) continue;
      score=8-Math.min(...p.zones.hand.map(plan.keepValue));
    }
    if (action.key==='black-buu') score=plan.angerValue(1)+Math.min(6,mp(p).maxStages-p.stages);
    if (action.key==='black-smoke-dragon' && other.zones.discard.length<6) continue;
    if (action.key==='giru-sensei') score=9;
    add(score,action);
  }
  const discard=discardAttack(game,seat,plan.keepValue);
  if (game.assaultAttackOption) add(6,{type:'assaultAttack',expectedVersion:game.version});
  for (const copy of game.repeatCounters || [])
    add(6,{type:'repeatCounterattack',uid:copy.uid,expectedVersion:game.version});
  // Do not spend the last card on a nonlethal play when discarding it wins.
  // Prefer an ordinary lethal attack that leaves the rest of combat available.
  if (discard && (!attacks.length || !game.handAttackOption.final ||
      discard.clearWin && !attacks.some(a=>a.lethal))) plays.push(discard);
  const danger=!other.finalPhysicalUsed && (count(other.zones.hand)>0 || attackPower(plan.defender,'mp'));
  if (danger && (!attacks.length || p.zones.deck.count<=4)) {
    for (const play of plays) if (play.ends) play.score=p.zones.deck.count<=4 ? 14 : 4;
  }
  return [...ranked(plays.filter(p=>p.score>0),tablePreference(memory,8,other,game)),{type:'passAttack'}];
}

// The strategy only receives the same seat-filtered view as a connected player.
// Candidates are ordered by preference. Only a successful reducer action counts as a move.
export function computerActions(game, seat, memory) {
  if (decisionSeat(game) !== seat) return [];
  const player = game.players[seat], power = game.pendingPower, attack = game.pendingAttack;
  const plan = assess(game,seat,memory);
  if (power) return powerChoice(game,seat,plan);
  const options = player.availableCards.map(key => {
    const [from, uid] = key.split(':');
    const card = from === 'sensei' ? player.sensei : from === 'dragonballs'
      ? player.zones.dragonballs.find(c => c.uid === uid) : combatCardsIn(player, from).find(c => c.uid === uid);
    return {from, card};
  }).filter(option => option.card);

  if (attack) return defenseActions(game,seat,options,{requiresManualEffect,tablePowers,
    handBlockPreference:attack.type==='physical' ? memory?.physicalBlockChoice : memory?.energyBlockChoice,
    keepValue:plan.keepValue,angerValue:plan.angerValue,effectValue:plan.effectValue});
  if (game.turnResolving) return [];
  const step = {type:'turnAction', expectedVersion:game.version};
  if (game.phase === 'Planning') return planning(game,seat,options,plan,step,memory);
  if (game.phase === 'Declare') return [{...step,combat:wantsCombat(game,seat,plan,memory)}];
  if (game.phase === 'Power Up' && game.canAdvanceWithDiscard) return [{type:'ascend'},step];
  if (game.phase !== 'Combat') return [step];
  if (player.finalPhysicalUsed) return [{type:'passAttack'}];
  return combatActions(game,seat,options,plan,memory);
}
