import {attackPower, cardPlayPlan, defensePower} from './card-play.js?v=20270101-crd';
import {cardData, cardName, cardRules, compileCard} from './card-rules.js?v=20270102-trunks-pausing';
import {mp} from './arena-computer-plan.js?v=20270102-trunks-pausing';

const permanent = card => ['drills','noncombat','dragonballs','allies','location'].includes(cardPlayPlan(card)?.to);

// Add to the hand one card at a time, pricing each pick against cards already
// kept. This also works in reverse when the only choice is which cards to lose.
function buildHand(game, seat, pool, count, plan, discard) {
  const player = game.players[seat], opponent = game.players[1-seat];
  const defending = discard ? game.turn === seat : game.phase === 'Combat';
  const threat = attackPower(mp(opponent),'mp')?.type;
  const stages = defending ? plan.stages : plan.afterPowerUp;
  const describe = card => {
    const attack = attackPower(card,'hand');
    const cost = attack ? plan.attackInfo(card,'hand',attack).cost : 0;
    const stops = ['energy','physical'].filter(type => defensePower(card,'hand',{type})?.outcome === 'blocked');
    return {attack,cost,stops,id:card.id,placement:permanent(card)};
  };
  const chosen = discard ? [] : player.zones.hand.map(describe);
  const remaining = pool.map(option => ({...describe(option.card),option,value:plan.keepValue(option.card)}));
  const picks = [];
  while (picks.length < count && remaining.length) {
    const attacks = chosen.filter(c => c.attack && c.cost <= stages);
    const spent = attacks.reduce((n,c) => n+c.cost,0);
    const covered = new Set(chosen.flatMap(c => c.stops));
    function score(c) {
      let value = c.value;
      if (c.attack) {
        if (c.cost > stages) value -= 9;
        else if (!attacks.length) value += defending ? 2 : 4;
        else if (spent + c.cost > stages) value -= 3;
        else if (attacks.length === 1 && !defending) value += 1;
      }
      if (c.stops.length) {
        if (!covered.size) value += defending ? 4 : 2;
        if (c.stops.includes(threat) && !covered.has(threat)) value += 2;
        if (c.stops.every(t => covered.has(t))) value -= 3;
      }
      if (c.placement && !discard && defending) value -= 9;
      if (c.placement && chosen.some(p => p.id === c.id)) value -= 6;
      return value;
    }
    remaining.sort((a,b) => score(b) - score(a));
    const next = remaining.shift();
    chosen.push(next);
    picks.push(next.option);
  }
  if (discard) return remaining.map(c => c.option);
  // After the attacker's Draw Step, slot four is on top for Cell #130.
  if (game.pendingPower?.setupSaiyan) {
    const cost = remaining.filter(c => cardData(c.option.card).style==='Saiyan').sort((a,b)=>a.value-b.value)[0];
    if (cost) {
      remaining.splice(remaining.indexOf(cost),1);
      picks.push(cost.option);
    }
  }
  // Leave high Endurance nearest the top against the next hit.
  const endurance = c => Number(cardRules(c.option.card).match(/\bEndurance:? (\d+)/i)?.[1] || 0);
  return picks.concat(remaining.sort((a,b) => endurance(b)-endurance(a) || b.value-a.value).map(c => c.option));
}

// Naming effects may list the entire catalog. Choose from known information
// instead of assuming the first title appears in either player's Life Deck.
function nameCard(game, seat, options, keepValue) {
  const player = game.players[seat], opponent = game.players[1-seat];
  const ownSearch = /^Name a Setup or Drill/i.test(game.pendingPower.prompt);
  const titles = new Set(options.map(o => o.value));
  const candidates = [];
  if (ownSearch) {
    const spent = new Map();
    for (const zone of Object.values(player.zones)) if (Array.isArray(zone))
      for (const c of zone) spent.set(c.id,(spent.get(c.id)||0)+1);
    for (const c of player.decklist?.cards || []) {
      if (c.qty > (spent.get(c.id)||0) && titles.has(cardName(c))) candidates.push(c);
    }
  } else {
    const friendly = new Set([...player.zones.hand,...player.zones.drills,...player.zones.noncombat].map(cardName));
    for (const zone of ['drills','noncombat','allies','hand','discard','removed']) {
      if (!Array.isArray(opponent.zones[zone])) continue;
      const seen = opponent.zones[zone].filter(c => !c.faceDown && titles.has(cardName(c)) && !friendly.has(cardName(c)));
      if (seen.length) { candidates.push(...seen); break; }
    }
  }
  if (candidates.length) return cardName(candidates.sort((a,b) => keepValue(b)-keepValue(a))[0]);
  // With no revealed targets, prefer the opposing style to a blind guess.
  if (!ownSearch && opponent.tokui && opponent.tokui !== player.tokui)
    return options.find(o => o.value.startsWith(opponent.tokui+' '))?.value;
}

function optionalUse(game, seat, keepValue) {
  const {prompt} = game.pendingPower, player = game.players[seat], other = game.players[1-seat];
  const life = player.zones.deck.count;
  if (/shuffle your hand .*draw the same/i.test(prompt))
    return player.zones.hand.some(c => permanent(c)) || player.zones.hand.every(c => keepValue(c)<5);
  if (/discard your top Life Deck card to make .*focused/i.test(prompt))
    return life > 1 && !game.pendingAttack?.focused && (other.zones.hand.count ?? other.zones.hand.length) > 0;
  if (/discard a card to limit .*Endurance/i.test(prompt))
    return player.zones.hand.some(c => keepValue(c)<5);
  if (/^You may (discard|banish) (a|one) (Setup|Drill)( in play)?$/i.test(prompt))
    return !!other.zones[/Setup/i.test(prompt) ? 'noncombat' : 'drills'].length;
  if (/^You may raise your opponent[’']s anger/i.test(prompt)) return false;
  const draw = prompt.match(/^(?:You may )?Draw (a|one|\d+) cards?\b/i);
  if (draw && life <= (Number(draw[1]) || 1)) return false;
  return true;
}

function chooseSingle(game, seat, options, {keepValue, angerValue, effectValue}) {
  const {prompt} = game.pendingPower, player = game.players[seat], other = game.players[1-seat];
  const has = value => options.some(o => o.value === value);
  if (has('yes') && has('no')) return optionalUse(game,seat,keepValue) ? 'yes' : 'no';
  if (has('lower')) return 'lower';
  if (has('stay')) return other.level > 1 && has('1') ? '1' : 'stay';
  if (has('play')) return 'play';
  if (/^Name a /i.test(prompt)) return nameCard(game,seat,options,keepValue);
  if (has('deck') && has('discard')) {
    // Recover a known eligible card rather than spend a Life Deck card.
    const type = /search for (?:an? )?(Drill|Ally|Allies)/i.exec(prompt)?.[1];
    const zone = type === 'Drill' ? 'drills' : 'allies';
    if (type && player.zones.discard.some(c => cardPlayPlan(c)?.to === zone &&
      !player.zones[zone].some(x => cardName(x) === cardName(c)))) return 'discard';
    return 'deck';
  }
  if (has('none') && game.pendingAttack?.cardId && prompt.includes('Empower')) {
    // Empower trades away effects printed after the selected damage bonus.
    const program = compileCard(game.pendingAttack.copy?.source || {id:game.pendingAttack.cardId});
    let best = 'none', gain = 0;
    for (const option of options) {
      const choice = program.empower[Number(option.value)];
      if (!choice) continue;
      const lost = ops => effectValue(ops.filter(op => op.index >= choice.index));
      const net = choice.amount - lost(program.immediate) - .7*lost(program.hit);
      if (net > gain) { gain = net; best = option.value; }
    }
    return best;
  }
  if (/^How many |^Choose the anger change/i.test(prompt)) return options.at(-1).value;
  if (/^Choose the life-card cost/i.test(prompt)) {
    if (/damage/.test(options[0].label)) return options.at(-1).value;
    // Avoid spending the last few life cards on a potentially blockable attack.
    const budget = Math.min(other.zones.deck.count, Math.floor(player.zones.deck.count/3));
    return options.findLast(o => Number(o.value) <= budget)?.value;
  }
  if (prompt.startsWith('Choose the anger effect')) {
    const lower = angerValue(-2,'opponent') > angerValue(2);
    return options.find(o => o.label.startsWith(lower ? 'Lower' : 'Raise'))?.value;
  }
  if (prompt.includes('card of your discard pile') && player.zones.discard.length) {
    const pile = player.zones.discard;
    return keepValue(pile[0]) > keepValue(pile.at(-1)) ? '1' : '0';
  }
  if (prompt.includes('card subtype')) {
    const count = type => other.zones.discard.filter(c => cardData(c).type===type).length;
    return options.sort((a,b) => count(b.value)-count(a.value))[0].value;
  }
  return options.find(o => o.value === String(seat) &&
    (o.label === player.name || o.label.startsWith(player.name+' · ')))?.value;
}

function cardChoices(game, seat, options, plan) {
  const {keepValue} = plan;
  const power = game.pendingPower, {prompt,min,max} = power;
  const player = game.players[seat], other = game.players[1-seat];
  if (power.drawOrder) return buildHand(game,seat,options,3,plan,false);
  if (power.sourceName === 'Discard Step') return buildHand(game,seat,options,options.length-min,plan,true);

  // Zone moves identify their owner in the public option value (seat:zone:uid).
  // Direct card picks use a uid and can be compared to our own visible zones.
  const costs = /^(?:pay the cost|discard\b|banish\b|blank a|shuffle a dragon ball|shift an ultra rare)|\bto (?:discard|banish)\b|→ (?:discard|removed)\b|hand →|discards to advance/i.test(prompt);
  const opposing = /opposing|opponent[’']s hand|^Discard up to four cards with different titles/i.test(prompt);
  const stripSensei = prompt.includes('from the Sensei Decks');
  const prevent = prompt.includes('Each prevents 2 life cards');
  const personality = (p,uid) => mp(p).uid===uid ? mp(p) : p.zones.allies.find(c=>c.uid===uid);
  const canRefill = prompt==='Choose a Personality.' && options.some(o=>personality(player,o.value));
  const mine = option => {
    if (/^[01]:/.test(option.value)) return option.value.startsWith(seat+':');
    if (stripSensei) return player.zones.senseiDeck.some(c => c.uid === option.value);
    return !opposing;
  };
  function score(option) {
    const card = option.card, style = cardData(card).style;
    let value = keepValue(card);
    if (power.ordered && /opponent[’']s Life Deck/.test(prompt)) return -value;
    if (prompt === 'Choose a Personality.') {
      // Refill our side when allowed. Opposing-only choices drain stages.
      const owner=canRefill ? player : other, target=personality(owner,option.value);
      if (!target) return -1;
      const stages=target===mp(owner) ? owner.stages : target.stages;
      const active=(owner.controlledAlly || mp(owner).uid)===target.uid;
      const useful=canRefill ? (target.maxStages ?? 10)-stages : stages;
      return useful>0 ? useful + (active ? 3 : 0) : 0;
    }
    if (stripSensei || costs) {
      if (!mine(option)) return 10 + value;
      if (power.sourceType === 'mastery' && player.mastery?.id === 'cell-126-blue-style-mastery' && style==='Blue')
        value -= plan.angerValue(-2,'opponent');
      if (power.sourceType === 'mastery' && player.mastery?.id === 'cell-129-black-style-mastery' && style==='Black') value -= 2;
      return -value;
    }
    if (option.value.startsWith('discard:')) value += 1;
    return value;
  }
  const ranked = options.map(option => ({option,score:score(option)})).sort((a,b) => b.score-a.score);
  let count = max;
  if (prevent) count = Math.ceil((game.pendingAttack?.damageEstimate?.life || 0)/2);
  else if (stripSensei || costs) {
    count = ranked.filter(x => !mine(x.option)).length;
    if (/to perform a physical attack/i.test(prompt)) count = 1;
  } else if (!min && /from (the top \d+ cards of )?your Life Deck/i.test(prompt)) {
    count = Math.min(count,player.zones.deck.count-1);
  }
  count = Math.min(max,Math.max(min,count));
  const selected = [], names = new Set();
  let drillStyle;
  for (const {option} of ranked) {
    if (selected.length === count) break;
    if (power.distinctNames && names.has(option.label)) continue;
    if (prompt.startsWith('Search for two Drills')) {
      const style = cardData(option.card).style;
      if (style && style!=='Freestyle' && !compileCard(option.card).ignoreDrillStyle) {
        if (drillStyle && drillStyle!==style) continue;
        drillStyle=style;
      }
    }
    names.add(option.label);
    selected.push(option);
  }
  return selected;
}

export function powerChoice(game, seat, plan) {
  const power = game.pendingPower;
  if (!power || power.manual || power.ruling || power.chooser !== seat) return [];
  const options = power.options.filter(o => !o.disabled && !o.needsRuling);
  const action = values => ({type:'powerChoice',id:power.id,values});
  if (!power.max) return [action([])];
  if (options.length < power.min) return [];
  let picks;
  if (options.length && options.every(o => o.card)) picks = cardChoices(game,seat,options,plan);
  else {
    const preferred = options.length && chooseSingle(game,seat,options,plan);
    const ranked = options.sort((a,b) => Number(b.value===preferred)-Number(a.value===preferred));
    const seen = new Set();
    picks = ranked.filter(o => !power.distinctNames || (!seen.has(o.label) && seen.add(o.label))).slice(0,power.min || 1);
  }
  if (picks.length < power.min) return [];
  const choices = [action(picks.map(o => o.value))];
  // Preserve a legal exit if the reducer rejects a cost or a pair of cards
  // which cannot be in play together. Never confirm a manual ruling.
  if (picks[0]?.value === 'yes' && options.some(o => o.value === 'no')) choices.push(action(['no']));
  if (power.min === 0 && picks.length) choices.push(action([]));
  return choices;
}
