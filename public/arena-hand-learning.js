import {availableCards, combatDefense} from './arena-availability.js?v=20261230-arena-reports';
import {attackPower} from './card-play.js?v=20261230-arena-reports';
import {passiveDefense} from './arena-passive-defense.js?v=20261230-arena-reports';
import {attackDamage, damageTraits} from './attack-damage.js?v=20261230-arena-reports';
import {emptyCounts} from './arena-learning.js?v=20261231-table';

// Look at the acting seat's legal alternatives only after a successful move.
// Use the reducer's existing Undo snapshot. No copy of a hand, card ID or list
// of legal actions survives the check. These counters never go to a seat view.
export function observeHandChoice(counts, game, seat, action) {
  const undo = game.undo;
  if (!undo || undo.seat !== seat || undo.action !== action.type) return counts;
  if (!['attack','play','respond'].includes(action.type)) return counts;
  // Optional previews must never prevent a valid move from being committed.
  try { return compareOptions(counts,undo.state,game.pendingAttack,seat,action); }
  catch { return counts; }
}

function compareOptions(counts, before, declared, seat, action) {
  if (before.phase !== 'Combat' || before.pendingPower || before.autoTurn) return counts;
  const attack = before.pendingAttack;
  const hand = before.players[seat].zones.hand;
  let choices;
  if (attack) {
    const playBlock = action.choice === 'card' && action.from === 'hand';
    if (action.type !== 'respond' || (!playBlock && action.choice !== 'take') ||
        attack.owner === seat || attack.resolution || attack.masked || attack.unstoppable ||
        !['physical','energy'].includes(attack.type) || !hand.length) return counts;
    const legal = availableCards(before,seat);
    const canBlock = hand.some(card => (!playBlock || card.uid === action.uid) &&
      legal.includes('hand:'+card.uid) && combatDefense(before,seat,card,'hand')?.outcome === 'blocked');
    if (!canBlock || passiveDefense(before,attack,damageTraits(before,attack))?.stops ||
        attackDamage(before,attack).reason) return counts;
    choices = counts?.choices ? {...counts.choices} : emptyCounts();
    const faced = attack.type+'Faced';
    if (choices[faced] >= 128) return counts;
    choices[faced]++;
    if (playBlock) choices[attack.type+'Blocked']++;
  } else {
    if (hand.length < 2 || !(action.type === 'play' || action.type === 'attack' && action.from === 'hand') ||
        declared?.owner !== seat || declared.uid !== action.uid || declared.from !== 'hand' ||
        !['physical','energy'].includes(declared.type)) return counts;
    const legal = availableCards(before,seat);
    const other = declared.type === 'physical' ? 'energy' : 'physical';
    if (!legal.includes('hand:'+action.uid) || !hand.some(card => legal.includes('hand:'+card.uid) &&
        attackPower(card,'hand')?.type === other)) return counts;
    choices = counts?.choices ? {...counts.choices} : emptyCounts();
    if (choices[declared.type] >= 128) return counts;
    choices[declared.type]++;
  }
  return {...(counts || emptyCounts()),choices};
}
