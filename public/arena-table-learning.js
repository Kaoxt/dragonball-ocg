import {availableCards} from './arena-availability.js?v=20261230-arena-reports';
import {attackPower, cardPlayPlan} from './card-play.js?v=20261230-arena-reports';
import {cardPowerPlan, isNamedByGuard} from './card-effects.js?v=20261230-arena-reports';
import {compileCard, playerCondition, supportedCondition} from './card-rules.js?v=20261230-arena-reports';
import {emptyCounts} from './arena-learning.js?v=20261231-table';

// Use the same visible context for teaching and planning. Neither card names
// nor face-down information are part of the state stored for a decision.
export function tableState(player, game) {
  const active = c => !c.faceDown && (!game || c.blankTurn !== game.turnNumber && !isNamedByGuard(game,c));
  return Number(player.zones.drills.some(active)) + 2 * Number(player.zones.noncombat.some(active));
}

export function requiresManualEffect(game, seat, card, from, includeHit = false) {
  const program = compileCard(card), player = game.players[seat];
  function manual(op) {
    if (op.op === 'manual') return true;
    if (!['require','if','conditional'].includes(op.op)) return false;
    if (!supportedCondition(op.condition)) return true;
    // Only follow branches determined from the same public board used by
    // the strategy. Optional powers can still be declined when offered.
    const check = playerCondition(op.condition);
    if (!check || op.op === 'require') return false;
    const actor = from === 'allies' ? card : player.zones.allies.find(a => a.uid === player.controlledAlly)
      || player.personalities[player.level - 1];
    const applies = check(player, game.players[1-seat], actor);
    return (applies ? op.ops || op.yes : op.no)?.some(manual) || false;
  }
  return program.immediate.some(manual) || includeHit && program.hit.some(manual);
}

function placement(game, seat, action) {
  const hand = game.players[seat].zones.hand;
  if (hand.length < 2) return;
  const to = cardPlayPlan(hand.find(card => card.uid === action.uid))?.to;
  if (to !== 'drills' && to !== 'noncombat') return;
  const other = to === 'drills' ? 'noncombat' : 'drills';
  const legal = availableCards(game,seat);
  if (legal.includes('hand:'+action.uid) && hand.some(card =>
    legal.includes('hand:'+card.uid) && cardPlayPlan(card)?.to === other)) return to;
}

function activation(game, seat, action) {
  const {from, key, uid} = action, {zones} = game.players[seat];
  if (key !== 'card' || !['drills','noncombat'].includes(from) ||
      !zones.drills.length || !zones.noncombat.length) return;
  const legal = availableCards(game,seat);
  // Only compare powers the planner could actually use in the Attack Phase.
  // An attack from a Setup and a passive Drill are not activation choices.
  function usable(card, zone) {
    if (!legal.includes(zone+':'+card.uid) || attackPower(card,zone) ||
        compileCard(card).immediate.some(op => op.op === 'endCombat')) return false;
    const plan = cardPowerPlan(game,seat,card,zone);
    return plan && !plan.exceptions.length && plan.actions.some(a => a.key === 'card' && !a.reason) &&
      !requiresManualEffect(game,seat,card,zone);
  }
  const other = from === 'drills' ? 'noncombat' : 'drills';
  if (zones[from].some(c => c.uid === uid && usable(c,from)) &&
      zones[other].some(c => usable(c,other))) return from;
}

// One base-36 digit per voluntary decision. Bits 3–4 select placement,
// declaration or activation. Bits 1–2 describe the board. Bit 0 selects
// Setup over Drill or passing over declaring. Undo restores the prior digits.
function tableDecision(game, seat, action) {
  if (game.status !== 'playing' || game.pendingPower || game.pendingAttack || game.autoTurn) return;
  if (game.phase === 'Declare' && action.type === 'turnAction' && game.turn === seat) {
    const player = game.players[seat];
    if (typeof action.combat !== 'boolean' || game.forcedDeclarationTurn === game.turnNumber ||
        game.fieldPlayedTurn === game.turnNumber || player.cardEffects?.longJourneyTurns > 0) return;
    return 8 + 2 * tableState(player,game) + Number(!action.combat);
  }
  let zone;
  if (action.type === 'play' && ['Planning','Non-Combat'].includes(game.phase) && game.turn === seat)
    zone = placement(game,seat,action);
  if (action.type === 'usePower' && game.phase === 'Combat' && (game.combatActor ?? game.turn) === seat)
    zone = activation(game,seat,action);
  if (zone) return (action.type === 'play' ? 0 : 16) +
    2 * tableState(game.players[1-seat],game) + Number(zone === 'noncombat');
}

export function observeTableChoice(counts, game, seat, action) {
  const undo = game.undo;
  if (!undo || undo.seat !== seat || undo.action !== action.type) return counts;
  // Preview the options from the reducer's existing pre-action state. A
  // missing preview must never invalidate a successful action.
  try {
    const code = tableDecision(undo.state,seat,action);
    if (code === undefined) return counts;
    const table = counts?.table ? [...counts.table] : ['',''];
    table[seat] = (table[seat] + code.toString(36)).slice(-64);
    return {...(counts || emptyCounts()),table};
  } catch { return counts; }
}
