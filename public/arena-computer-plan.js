import {tendencies} from './arena-computer-memory.js?v=20261231-table';
import {attackPower, cardPlayPlan, defensePower} from './card-play.js?v=20270101-crd';
import {cardData, compileCard, namedForPersonality, playerCondition} from './card-rules.js?v=20270102-trunks-pausing';
import {attackTable, physicalAttackTable, allyPowerRating, sameDragonBall} from './attack-damage.js?v=20270102-trunks-pausing';
import {attackStageCost, cannotWinByAnger, personalityPur, protectedDrills} from './table-powers.js?v=20270102-trunks-pausing';

export const count = pile => pile.count ?? pile.length;
export const mp = player => player.personalities[player.level-1];
const controller = player => player.zones.allies.find(c=>c.uid===player.controlledAlly) || mp(player);
const blueMasteries = ['trunks-149-blue-style-mastery','cosmic-anthology-ca34-blue-style-mastery'];

// Use the same public information as a player. Values are estimates of life
// cards saved or lost, never changes to the game or the costs paid by a card.
export function assess(game, seat, memory) {
  const {physicalBias,physicalStops,energyStops}=tendencies(memory);
  const us = game.players[seat], them = game.players[1-seat];
  const actor = controller(us), defender = controller(them);
  const table = game.physicalAttackTable ?? physicalAttackTable(game);
  const defendingPower = defender === mp(them) ? them.power : allyPowerRating(defender);
  const stages = actor === mp(us) ? us.stages : actor.stages;
  const opposingStages = defender === mp(them) ? them.stages : defender.stages;
  const afterPowerUp = Math.min(mp(us).maxStages, us.stages + (personalityPur(game,seat,mp(us)) || 0) + (us.tokui ? 1 : 0));
  const winter = game.players.some(p=>p.zones.location.some(c=>!c.faceDown &&
    c.blankTurn!==game.turnNumber && c.id==='android-093-winter-countryside'));
  const highest = Math.max(us.personalities.length, them.personalities.length);

  function angerChange(p,q,amount) {
    const goal = !q.masteryDisabled && blueMasteries.includes(q.mastery?.id) ? 6 : 5;
    const delta = Math.max(-p.anger,Math.min(amount,goal-p.anger,winter ? 1 : Infinity));
    return {goal,delta,raises:p.anger+delta>=goal};
  }

  // North Kai has only two uses. Judge the opposing Mastery from public
  // resources in Planning, without assuming a future hit or a particular draw.
  function useNorthKai() {
    if (!them.mastery || them.masteryDisabled || game.combatSkipReason) return false;
    const pile = them.zones.discard, top = pile.at(-1);
    switch (them.mastery.id) {
      case 'trunks-144-red-style-mastery': {
        // A routine anger gain costs them an attack. Save the shutdown for
        // an advancement (including a winning one) or a full stage refill.
        if (!top || them.advancement==='discard' || them.zones.deck.count<=3) return false;
        const gain = cardData(top).style==='Red' ? 2 : 1;
        return angerChange(them,us,gain).raises &&
          (them.level<them.personalities.length || them.stages<mp(them).maxStages);
      }
      case 'trunks-147-namekian-style-mastery':
      case 'cell-131-red-style-mastery':
      case 'cell-141-namekian-style-mastery':
        return pile.length>0;
      case 'world-games-126-freestyle-mastery':
        return !!top && namedForPersonality(mp(them),top);
      case 'world-games-119-black-style-mastery':
        return us.zones.drills.some(c=>!protectedDrills(game,seat,c)) || us.zones.noncombat.length>0;
      case 'majin-buu-142-orange-style-mastery':
        return them.zones.drills.some(c=>!c.faceDown && cardData(c).style==='Orange' && !protectedDrills(game,1-seat,c));
      case 'baby-221-orange-technique-mastery':
        // The opening Drill search has already resolved before Planning.
        return false;
      case 'trunks-148-saiyan-style-mastery':
      case 'cell-130-saiyan-style-mastery':
      case 'world-games-139-namekian-style-mastery':
      case 'world-games-148-saiyan-style-mastery':
        // Denying extra entry draws can matter even in the first Combat.
        // Don't save the opponent from exhausting their own Life Deck.
        return them.zones.deck.count>4;
      default:
        // For uncertain payoffs like damage bonuses or hand-based blocks,
        // wait for pressure on life, anger or Dragon Balls. The defender
        // normally draws three before the first attack.
        return us.zones.deck.count<=6 || them.zones.deck.count<=9 ||
          [us,them].some(p=>p.zones.dragonballs.length>=6 || (p.advancement!=='discard' && p.anger>=3));
    }
  }

  function angerValue(amount, target='self') {
    const other = target==='opponent';
    const [p,q] = other ? [them,us] : [us,them];
    if (!amount || p.advancement==='discard' ||
        (other && amount<0 && !p.senseiDisabled && p.sensei?.id==='kid-buu-102-goku-sensei')) return 0;
    const {goal,delta,raises} = angerChange(p,q,amount);
    const wins = p.level+1===highest && p.personalities.length===highest && !cannotWinByAnger(game,other?1-seat:seat);
    // Even at the last level, cycling anger can refill an exhausted MP.
    const pressure = p.level===p.personalities.length ? .25 : wins ? 2.8 : 1.8;
    let value = delta * pressure;
    if (raises) value += wins ? 100 : 3 + (mp(p).maxStages-p.stages)*.35;
    if (delta<0 && p.anger>=goal-2) value -= wins ? 5 : 1;
    return other ? -value : value;
  }

  function effectValue(ops, performer=actor) {
    let score = 0;
    for (const op of ops || []) {
      const opposing = op.target==='opponent' || op.target==='opponentPersonality' || op.target==='opponentPerformer';
      const p = opposing ? them : us;
      const n = Number.isFinite(op.amount) ? op.amount : 1;
      switch(op.op) {
        case 'anger': case 'angerChoice': score += angerValue(n,op.target); break;
        case 'levelDown': if (opposing) score += Math.min(p.level-1,op.toLevel===1?p.level-1:n)*6; break;
        case 'levelUp': if (us.level<us.personalities.length) score += 6; break;
        case 'draw': {
          const amount = op.until ? Math.max(0,op.until-count(p.zones.hand)) : n;
          score += (opposing ? -1 : 1)*Math.min(3,amount)*(p.zones.deck.count<=amount+1 ? -3 : 3.6);
          break;
        }
        case 'search': score += op.to==='play' || op.to==='hand' ? 4 : 2; break;
        case 'move': {
          const available = op.from==='table' ? p.zones.drills.length+p.zones.noncombat.length+p.zones.allies.length :
            p.zones[op.from] ? count(p.zones[op.from]) : 1;
          const amount = Math.min(available,n,4);
          if (op.from==='hand') score += (opposing ? 4.8 : -3.6)*amount;
          else if (op.to==='hand') score += (opposing ? -3 : 3.6)*amount;
          else if (op.from==='deck') score += (opposing ? 1 : -1)*amount;
          else if (op.to==='deck') score += (opposing ? -1 : 1)*amount;
          else if (op.from!=='discard') score += (opposing || op.target==='either' ? 2.8 : -2)*amount;
          break;
        }
        case 'stages': {
          const change = op.full ? mp(p).maxStages-p.stages : Math.max(-p.stages,Math.min(mp(p).maxStages-p.stages,n));
          score += change * (opposing ? -.55 : .55);
          break;
        }
        case 'fixedLifeCost': score -= n; break;
        case 'skipAttack': case 'forbidAttack': case 'floatingStop': case 'disablePersonalityPowers': score += 3; break;
        case 'capture': score += them.zones.dragonballs.length ? 6 : 0; break;
        case 'optional': score += Math.max(0,effectValue(op.ops,performer)); break;
        case 'if': case 'conditional': {
          const test=playerCondition(op.condition);
          if (test) score += effectValue(test(us,them,performer) ? op.ops || op.yes : op.no,performer);
          break;
        }
      }
    }
    return score;
  }

  // Combat previews already include modifiers, prevention and stage overflow.
  // For future draws and choices without a preview, use a conservative estimate.
  function attackInfo(card, from, attack) {
    const preview = game.attackPreviews?.[card.uid];
    const exact = preview?.startsWith('If unblocked');
    const text = exact ? preview : attack.damage || (attack.type==='energy'?'4 life cards':'AT stages');
    const performer = from === 'allies' ? card : actor;
    const at = attackTable(performer === mp(us) ? us.power : allyPowerRating(performer), defendingPower, table, game.format) ?? 1;
    const amount = unit => {
      const match = text.match(new RegExp('(?:(?:P?AT)(?: *([+-]) *(\\d+))?|(\\d+)) '+unit,'i'));
      if (!match) return 0;
      return match[3] ? Number(match[3]) : Math.max(0,at+(match[1]==='-'?-1:1)*Number(match[2]||0));
    };
    const raw = amount('stage');
    const life = amount('life card') + (exact ? 0 : Math.max(0,raw-opposingStages));
    const stageDamage = Math.min(raw,opposingStages);
    // Availability checks the Ally payment separately. Don't also budget MP stages.
    const cost = compileCard(card).allyPaysAttack ? 0 :
      attackStageCost(game,seat,card,from==='allies'?card:actor,attack.type==='energy',true);
    // Denying the last few stages can shut down a whole energy counterattack.
    const damage = life + stageDamage*.45 + (stageDamage && opposingStages-stageDamage<=1 ? 1.2 : 0);
    return {cost,life,stageDamage,damage,exact,lethal:!!exact && life>=them.zones.deck.count && life>0};
  }

  // A single valuation is used for search, discard, payments and draw ordering.
  // Card options from a private choice may contain just the public catalog ID.
  const values = new Map();
  function keepValue(card) {
    if (!card) return 0;
    if (values.has(card.id)) return values.get(card.id);
    const destination = cardPlayPlan(card)?.to;
    const program = compileCard(card);
    const attack = attackPower(card,'hand');
    const benefits = effectValue(program.immediate);
    let value = 2;
    if (destination==='dragonballs') {
      value = game.players.some(p=>p.zones.dragonballs.some(c=>sameDragonBall(c,card))) ? 1 : 9;
    } else if (destination==='allies' || destination==='drills' || destination==='noncombat') {
      const duplicate = us.zones[destination].some(c=>c.id===card.id);
      value = duplicate && program.unique ? 1 : 4 + (program.entry.length ? 2 : 0) + (benefits>0 ? 1 : 0);
    } else if (destination==='location') value = 2;
    else if (attack) {
      const {damage,cost} = attackInfo(card,'hand',attack);
      value = 3.6 + damage*.6 + benefits*.7 + effectValue(program.hit)*.35 - cost*.35 +
        (attack.unstoppable ? 2 : attack.focused ? .7 : 0) + Math.min(program.remain,2);
    } else if (['Combat','Event'].includes(cardData(card).type)) value = 3 + benefits;
    const blocks = ['physical','energy'].filter(type=>defensePower(card,'hand',{type})?.outcome==='blocked');
    if (blocks.length) {
      const threat = attackPower(defender,defender===mp(them)?'mp':'allies');
      // Prefer coverage for the pressure we actually see, while keeping
      // universal defenses and a visible personality attack more valuable.
      const fit=blocks[0]==='physical' ? physicalBias : -physicalBias;
      value = Math.max(value,5.8 + (blocks.length===2 ? 2 : 1.2*fit) +
        (blocks.includes(threat?.type) ? .8 : 0) + benefits*.65);
    }
    if (program.immediate.some(op=>op.op==='manual')) value -= 3;
    value = Math.max(.5,Math.min(10,value));
    values.set(card.id,value);
    return value;
  }

  function expectedHit(type) {
    const stops=type==='physical' ? physicalStops : energyStops;
    return .72 - .26*stops;
  }
  return {stages,afterPowerUp,actor,defender,useNorthKai,angerValue,effectValue,attackInfo,keepValue,expectedHit};
}
