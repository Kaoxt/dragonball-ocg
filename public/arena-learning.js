export const followUpKeys = ['afterPhysicalHit','afterPhysicalBlock','afterEnergyHit','afterEnergyBlock'];

// Four boards (neither, Drill, Setup, both) for each of Planning, declaring
// Combat and using powers. Only completed matches produce shared estimates.
export const tableContexts = 12;

export function tableVotes(table, winner, practice = false) {
  if (!Array.isArray(table) || table.length !== 2 || ![0,1].includes(winner)) return;
  const sum = Array(tableContexts).fill(0), seats = Array(tableContexts).fill(0);
  for (let seat = 0; seat < (practice ? 1 : 2); seat++) {
    const events = table[seat];
    if (typeof events !== 'string' || !/^[0-9a-n]{0,64}$/.test(events)) return;
    const choices = Array(tableContexts).fill(0), count = Array(tableContexts).fill(0);
    for (const digit of events) {
      const event = parseInt(digit,36), index = event >> 1;
      choices[index] += event % 2 ? -1 : 1;
      count[index]++;
    }
    // A defeat is weak evidence against the play. Avoid treating a single
    // decision as the cause of a loss or letting long matches dominate.
    for (let i = 0; i < tableContexts; i++) if (count[i]) {
      sum[i] += (seat === winner ? 100 : -25) * choices[i] / count[i];
      seats[i]++;
    }
  }
  if (seats.some(Boolean)) return sum.map((n,i) => seats[i] ? Math.round(n / seats[i]) : null);
}

export const emptyCounts = () => ({
  physical:0, energy:0, physicalFaced:0, physicalBlocked:0, energyFaced:0, energyBlocked:0
});

// The pre-action attack and post-action result must describe the same outcome.
// Endurance and other prompts can keep an attack pending across several actions.
export function resolvedAttack(attack, result, version) {
  return Number.isSafeInteger(version) && (attack?.owner === 0 || attack?.owner === 1) &&
    (attack.type === 'physical' || attack.type === 'energy') &&
    result?.version === version && result?.owner === 1 - attack.owner &&
    typeof result.blocked === 'boolean';
}

// Only count human decisions. In practice the human attacks from seat 0 and
// defends against seat 1. Two-player rooms contribute both sides of each play.
export function observeMatch(counts, attack, result, version, practice = false) {
  if (!resolvedAttack(attack,result,version)) return counts;
  const thrown = !practice || attack.owner === 0;
  // The public view of a Masked attack may hide blocking restrictions.
  const defended = (!practice || attack.owner === 1) &&
    !attack.unstoppable && !attack.focused && !attack.masked;
  if (!thrown && !defended) return counts;
  const next = counts ? {...counts} : emptyCounts();
  const type = attack.type;
  if (thrown && next[type] < 128) next[type]++;
  if (defended && next[type+'Faced'] < 128) {
    next[type+'Faced']++;
    if (result.blocked) next[type+'Blocked']++;
  }
  return next;
}

// Record the same resolved event that produces the public battle log row.
// Never parse the display text, which mixes narration, player names and chat.
// Bit 2 identifies the attacking seat, bit 1 energy, bit 0 a block.
export function recordBattle(counts, attack, result, version, practice = false) {
  if (!resolvedAttack(attack,result,version)) return counts;
  const next = observeMatch(counts,attack,result,version,practice) || emptyCounts();
  const event = 4 * attack.owner + (attack.type === 'energy' ? 2 : 0) + Number(result.blocked);
  return {...next, battle:((counts?.battle || '') + event).slice(-128)};
}
