import {observeCombat, tendencies} from './arena-computer-memory.js?v=20261231-table';
import {recordBattle, followUpKeys, tableContexts, tableVotes} from './arena-learning.js?v=20261231-table';
import {observeHandChoice} from './arena-hand-learning.js?v=20261231-table';
import {observeTableChoice} from './arena-table-learning.js?v=20261231-table';

const validTicket = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value);
const request = {
  method:'POST', credentials:'omit', redirect:'error', referrerPolicy:'no-referrer',
  headers:{'Content-Type':'application/json'}
};

function sharedTendencies(memory) {
  const shared = tendencies(memory);
  for (const key of ['physicalChoice','physicalBlockChoice','energyBlockChoice',...followUpKeys]) {
    if (Number.isFinite(memory?.[key])) shared[key] = Math.max(-1,Math.min(1,memory[key]));
  }
  if (Array.isArray(memory?.table) && memory.table.length === tableContexts)
    shared.table = memory.table.map(n => Number.isFinite(n) ? Math.max(-1,Math.min(1,n)) : 0);
  return shared;
}

// Load alongside setup. Neither the player's login nor a match ID is needed.
export async function startPracticeLearning(format) {
  if (!['z','gt','expanded'].includes(format)) return null;
  try {
    const response = await fetch('/api/arena-learning/start', {
      ...request, body:JSON.stringify({format}), signal:AbortSignal.timeout(2000)
    });
    if (!response.ok) return null;
    const {ticket,memory} = await response.json();
    if (validTicket(ticket)) return {ticket,memory:sharedTendencies(memory)};
  } catch { /* Offline practice still adapts within this tab. */ }
  return null;
}

// Called only after an accepted, non-Undo action. If someone takes over a
// pending attack, resuming the computer mid-resolution must not count it.
export function observePractice(game, attack, automated, owner, action) {
  const manual = !automated || game.manualAttack;
  game.manualAttack = !!(manual && game.pendingAttack);
  if (manual) return;
  if (owner === 0 && action) {
    game.practiceCounts = observeHandChoice(game.practiceCounts,game,owner,action);
    game.practiceCounts = observeTableChoice(game.practiceCounts,game,owner,action);
  }
  if (!attack) return;
  game.computerMemory = observeCombat(game.computerMemory,attack,game.lastDamage,game.version);
  game.practiceCounts = recordBattle(game.practiceCounts,attack,game.lastDamage,game.version,true);
}

// Keep the shared starting estimate out of the tab's rematch memory and
// reports. Fade each estimate at the same rate as observeCombat's local one.
export function decisionMemory(game) {
  const local = tendencies(game.computerMemory);
  const shared = sharedTendencies(game.practiceLearning?.memory);
  // Only public outcomes from this game may inform a live decision. In
  // particular, never inspect this game's choices or the opponent's hand.
  const {physical=0,energy=0,physicalFaced=0,energyFaced=0,battle=''} = game.practiceCounts || {};
  const preference = shared.physicalChoice === undefined ? shared.physicalBias :
    .65 * shared.physicalBias + .35 * shared.physicalChoice;
  let bias = local.physicalBias + .5 * preference * .75 ** (physical + energy);
  // Seat 0 is human. Skip any intervening computer attacks (digits 4–7).
  const last = typeof battle === 'string' && battle.slice(-128).match(/([0-3])[4-7]*$/);
  const followUp = last && shared[followUpKeys[last[1]]];
  if (Number.isFinite(followUp)) bias = .65 * bias + .35 * followUp;
  const memory = tendencies({
    physicalBias:bias,
    physicalStops:local.physicalStops + .5 * shared.physicalStops * .75 ** physicalFaced,
    energyStops:local.energyStops + .5 * shared.energyStops * .75 ** energyFaced
  });
  for (const key of ['physicalBlockChoice','energyBlockChoice']) {
    if (shared[key] !== undefined) memory[key] = shared[key];
  }
  if (shared.table) memory.table = shared.table;
  return memory;
}

// Explicitly allowlist numbers from restored games, including nested choices.
function counters({physical,energy,physicalFaced,physicalBlocked,energyFaced,energyBlocked}) {
  const counts = {physical,energy,physicalFaced,physicalBlocked,energyFaced,energyBlocked};
  return Object.values(counts).every(n => Number.isSafeInteger(n) && n >= 0 && n <= 128) ? counts : null;
}

// Finalize on leaving the finished table. A ticket can be redeemed only once.
export async function sharePractice(game) {
  const ticket = game?.practiceLearning?.ticket;
  if (game?.computerSeat !== 1 || game.status !== 'finished' || !validTicket(ticket) || !game.practiceCounts) return;
  const counts = counters(game.practiceCounts);
  if (!counts) return;
  const {choices,battle} = game.practiceCounts;
  if (choices) {
    counts.choices = counters(choices);
    if (!counts.choices) return;
  }
  const votes = tableVotes(game.practiceCounts.table,game.winner,true);
  if (votes) counts.table = votes;
  if (!(counts.physical || counts.energy || counts.physicalFaced || counts.energyFaced || counts.choices || votes)) return;
  if (typeof battle === 'string' && /^[0-7]{1,128}$/.test(battle)) counts.battle = battle;
  try {
    await fetch('/api/arena-learning/finish', {
      ...request, keepalive:true, body:JSON.stringify({ticket,counts})
    });
  } catch { /* Sharing is optional. Never queue a report on this device. */ }
}
