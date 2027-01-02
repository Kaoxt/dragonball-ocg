import {defensePower} from './card-play.js?v=20270101-crd';
import {cardData, compileCard} from './card-rules.js?v=20270102-trunks-pausing';
import {damageTraits} from './attack-damage.js?v=20270102-trunks-pausing';
import {assess,count} from './arena-computer-plan.js?v=20270102-trunks-pausing';

const blue = card => cardData(card).style === 'Blue';

// A reduction still allows HIT effects. Estimate only the marginal prevention
// against the public damage preview, which already includes passive defenses.
function afterReduction(attack, reductions, stagesAvailable) {
  let {life=0, stages=0} = attack.damageEstimate;
  for (const {mode, unit, value} of reductions) {
    if (mode === 'to') {
      const cap = Math.min(life + stages, value);
      stages = unit === 'stages' ? Math.min(stagesAvailable, cap) : 0;
      life = cap - stages;
    } else if (unit === 'life') life = Math.max(0, life - value);
    else {
      // Prevent stage damage before it spills over into life cards. Don't
      // count printed life damage as overflow on a mixed attack.
      const printed = attack.damage || '';
      const baseLife = /life card/i.test(printed) ? Number(printed.match(/\b(\d+) life cards?/i)?.[1] ?? life) : 0;
      const overflow = stages === stagesAvailable && /stages?/i.test(printed) ? Math.max(0, life - baseLife) : 0;
      const saved = Math.min(overflow, value);
      life -= saved;
      stages = Math.max(0, stages - (value - saved));
    }
  }
  return {life,stages};
}

function hitRisk(game,attack) {
  if (!attack.cardId || attack.hitAsSecondary || attack.masked) return 0;
  const hit = compileCard(attack.copy?.source || {id:attack.cardId}).hit;
  // Evaluate the printed HIT from the attacker's perspective using exactly
  // the same redacted board. No opponent hand or future draws are required.
  return hit.length ? assess(game,attack.owner).effectValue(hit) : 0;
}

export function defenseActions(game,seat,options,{requiresManualEffect,tablePowers,keepValue,angerValue,effectValue,handBlockPreference}) {
  const attack = game.pendingAttack, player = game.players[seat], enemy = game.players[1-seat];
  const respond = (choice, extra) => ({type:'respond',attackVersion:attack.version,choice,...extra});
  // Even a Final Physical Attack leaves the revealed Endurance choice legal.
  if (attack.endurance) return [respond('endurance')];
  const estimate = attack.damageEstimate;
  const take = estimate?.reason ? [] : [respond('take')];
  if (player.finalPhysicalUsed || attack.passiveStop) return take;

  const future = enemy.finalPhysicalUsed ? 0 : count(enemy.zones.hand);
  const ally = player.zones.allies.find(c=>c.uid===player.controlledAlly);
  const stages = ally ? ally.stages : player.stages;
  const stageValue = stages <= 3 ? .75 : .45;
  const danger = ({life=0,stages=0}) => {
    const remaining = player.zones.deck.count - life;
    const capture = player.zones.dragonballs.length && life >= 5;
    return life + stages * stageValue + (capture ? 3 : 0) +
      (remaining <= 0 ? 50 : remaining <= 3 ? 2 : 0);
  };
  // Masked attacks expose only their type. Prefer an appropriate block to
  // gambling on an unrevealed damage amount or a broad, Focused-sensitive stop.
  const incoming = estimate && !estimate.reason ? danger(estimate) : 5;
  const redPenalty = !enemy.masteryDisabled && enemy.mastery?.id === 'world-games-147-red-style-mastery' &&
    attack.type === 'energy' && cardData({id:attack.cardId}).style === 'Red' ? 2 : 0;
  const blockValue = incoming + hitRisk(game,attack) - danger({life:redPenalty,stages:0});
  const plays = take.map(action=>({action,score:0}));
  const add = (action,score) => plays.push({action,score});
  let unreducible;
  function reduce(action,reductions,cost) {
    if (!estimate || estimate.reason || (unreducible ??= damageTraits(game,attack).unreducible)) return;
    const saved = incoming - danger(afterReduction(attack,reductions,stages));
    if (saved > 0) add(action,saved-cost);
  }

  for (const {from,card} of options) {
    if (from === 'mastery' || from === 'sensei') continue;
    const defense = defensePower(card,from,attack,{ignoreFocused:player.blackFocused && /^Black /.test(card.name) && from !== 'drills'});
    if (!['blocked','reduced'].includes(defense?.outcome) || requiresManualEffect(game,seat,card,from)) continue;
    const action = respond('card',{from,uid:card.uid});
    // Preserve flexible hand blocks while the opponent still has follow-ups.
    let cost = .2;
    if (from === 'hand') {
      const otherType = attack.type === 'energy' ? 'physical' : 'energy';
      const universal = defensePower(card,from,{type:otherType})?.outcome === 'blocked';
      cost = (future ? .85 : .25) + .08 * keepValue(card) + (universal ? (future ? 1 : .3) : 0);
      // A voluntary block trend can break a close call about spending a card.
      // Keep it below half a life card and out of forced or hidden decisions.
      if (defense.outcome === 'blocked' && take.length && !attack.masked && blockValue > 0 &&
          Number.isFinite(handBlockPreference))
        cost -= .4 * Math.max(-1,Math.min(1,handBlockPreference));
    }
    const effects = compileCard(card).immediate;
    cost -= effectValue(effects);
    // Multi-attack stops pay off early but offer little on the last swing.
    const stop = effects.find(op=>op.op==='floatingStop');
    if (stop) cost += 3 - (stop.attackType ? 1 : 2) * Math.min(future,3);
    if (defense.outcome === 'blocked') add(action,blockValue-cost);
    else reduce(action,defense.reductions || [defense.reduction],cost);
  }

  for (const action of tablePowers(player,'defense')) {
    if (action.key === 'grand-kai') {
      reduce(action,[{mode:'by',unit:'stages',value:2}],.25);
    } else if (action.key === 'blue-buu' && !attack.focused) {
      const count = player.zones.discard.filter(blue).length;
      reduce(action,[{mode:'by',unit:'life',value:2*count}],.25 * Math.ceil((estimate?.life || 0)/2));
    } else if (['blue-cell','blue-summoning'].includes(action.key) &&
        !attack.focused && !attack.unstoppable && !attack.restricted) {
      const cell = action.key === 'blue-cell';
      const costs = player.zones.hand.filter(c=>cell || blue(c)).map(c=>.65 + .24*keepValue(c)).sort((a,b)=>a-b);
      const bonus = cell && player.zones.hand.some(blue) ? angerValue(-2,'opponent') : 0;
      add(action,blockValue + bonus - costs[0] - (cell ? 0 : costs[1]));
    }
  }
  return plays.sort((a,b)=>b.score-a.score).map(p=>p.action);
}
