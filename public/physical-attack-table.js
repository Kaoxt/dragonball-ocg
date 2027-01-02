// Chapter 6 follows the Buu Saga rulebook for Focused Z and legacy rooms.
// Z is a special rating, separate from the numeric bands A through I.
export const powerBands = Object.freeze([0, 1, 350000, 1300000, 2400000, 3550000, 4750000, 6000000, 7300000]);

// Expanded CRD §11 (p. 89) and the final Shadow Dragon Saga GT insert agree.
// https://static.zbindr.io/cards/dbz-gt/inserts/GT-INS-013.jpg
const gtBands = Object.freeze([0, 1, 1500000, 3650000, 5800000, 8550000, 11300000, 14650000, 18000000]);

// Majin Buu’s House is a Z card. It replaces the whole chart, including
// the printed power ranges, even in Expanded. It cannot enter Focused GT.
export const allowsTableB = format => format !== 'gt';
export function bandsFor(table, format) {
  if (table === 'B' && allowsTableB(format)) return powerBands;
  return format === 'gt' || format === 'expanded' ? gtBands : powerBands;
}

// Physical Attack Table B, attacker rows and defender columns, both A–I.
// https://pikasnaughtycorner.blogspot.com/2015/12/dragon-ball-zgt-integrated-rules-to.html
const tableB = [
  [3, 5, 3, 1, 2, 5, 2, 3, 3],
  [4, 2, 4, 1, 5, 4, 6, 6, 2],
  [3, 2, 1, 4, 4, 3, 1, 3, 6],
  [1, 2, 6, 5, 1, 4, 5, 3, 6],
  [5, 1, 3, 1, 2, 2, 5, 2, 6],
  [5, 6, 3, 4, 1, 3, 4, 1, 4],
  [4, 5, 4, 6, 5, 5, 1, 2, 6],
  [2, 3, 5, 5, 1, 6, 6, 4, 1],
  [1, 5, 4, 4, 2, 6, 6, 2, 6]
];

export function powerBand(rating, table = 'A', format = 'z') {
  if (rating === 'Z') return 9;
  if (!Number.isFinite(rating) || rating < 0) return null;
  return bandsFor(table, format).findLastIndex(min => rating >= min);
}

export function tableDamage(a, d, table = 'A', format = 'z') {
  if (a === 9 || d === 9) return 2;
  if (![a, d].every(i => Number.isInteger(i) && i >= 0 && i < powerBands.length)) return null;
  if (table === 'B' && allowsTableB(format)) return tableB[a][d];
  if (format === 'expanded' || format === 'gt') return Math.max(0, 2 * (a - d) + 1);
  return Math.min(8, Math.max(0, a - d + 1));
}

export function attackTable(attacker, defender, table = 'A', format = 'z') {
  return tableDamage(powerBand(attacker, table, format), powerBand(defender, table, format), table, format);
}

// Both seats share one field. Keep the rules engine's suppression check optional
// so the reference table can load without the Arena's full card catalog.
export function activeAttackTable(game, isSuppressed) {
  if (!allowsTableB(game?.format)) return 'A';
  const house = game?.players?.some(p => p.zones?.location?.some(card =>
    card.id === 'majin-buu-073-majin-buu-s-house' && !card.faceDown &&
    (card.blankTurn == null || card.blankTurn !== game.turnNumber) && !isSuppressed?.(game, card)));
  return house ? 'B' : 'A';
}
