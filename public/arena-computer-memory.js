// Recent public results only. Each tendency is a decaying average in [-1,1].
// Never retain cards, hands, names, match identifiers or a history of plays.
const bounded = n => Number.isFinite(n) ? Math.max(-1, Math.min(1,n)) : 0;
export function tendencies(memory) {
  return {
    physicalBias:bounded(memory?.physicalBias),
    physicalStops:bounded(memory?.physicalStops),
    energyStops:bounded(memory?.energyStops)
  };
}

// Called after the reducer accepts a move. The previous seat view supplies
// the attack class even for a Masked attack. A damage prompt may take several
// actions, so only the action completing the attack contributes a sample.
export function observeCombat(memory, attack, result, version) {
  if (!attack || !result || result.version!==version || result.owner!==1-attack.owner ||
      !['physical','energy'].includes(attack.type) || typeof result.blocked!=='boolean') return memory;
  const next=tendencies(memory);
  if (attack.owner===0) {
    next.physicalBias=.75*next.physicalBias + (attack.type==='physical' ? .25 : -.25);
  } else if (attack.owner===1 && !attack.unstoppable && !attack.focused) {
    // Compare normal, blockable attacks. A successful hit reduces the estimate
    // less than a block raises it, since most attacks already expect to hit.
    const key=attack.type==='physical' ? 'physicalStops' : 'energyStops';
    next[key]=.75*next[key] + (result.blocked ? .25 : -.1);
  }
  return next;
}

const key = format => 'arena-practice-trends-v1-'+format;
const known = format => ['z','gt','expanded'].includes(format);
export function practiceTendencies(format) {
  try {
    if (known(format)) return tendencies(JSON.parse(sessionStorage.getItem(key(format))));
  } catch { /* Storage can be disabled or stale. */ }
  return tendencies();
}

export function finishPractice(game) {
  if (game?.computerSeat!==1 || game.status!=='finished' || !known(game.format)) return;
  // Carry a weaker prior into the next completed-game rematch in this tab.
  const prior=tendencies(game.computerMemory);
  for (const field in prior) prior[field]*=.5;
  try { sessionStorage.setItem(key(game.format),JSON.stringify(prior)); } catch { /* Optional. */ }
}
