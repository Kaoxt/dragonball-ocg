import {followUpKeys, tableContexts} from '../../public/arena-learning.js';

const formats = ['z', 'gt', 'expanded'];
const fields = ['physical', 'energy', 'physicalFaced', 'physicalBlocked', 'energyFaced', 'energyBlocked'];
const optionalTendencies = ['physicalChoice','physicalBlockChoice','energyBlockChoice',...followUpKeys];
const tableKeys = Array.from({length:tableContexts},(_,i) => 'table'+i);
const lifetime = 86_400_000;
const minimumDuration = 15_000;
const batchSize = 5;
const battleLimit = 200;

export function arenaLearningSchema(db) {
  // Permanent totals cover 3 formats x 2 sources x 22 tendencies. Tickets never reference
  // players or rooms, and disappear on use or when pruning abandoned games.
  db.prepare(`CREATE TABLE IF NOT EXISTS arena_learning (
    format TEXT NOT NULL, source TEXT NOT NULL, tendency TEXT NOT NULL,
    matches INTEGER NOT NULL, total REAL NOT NULL, published REAL NOT NULL DEFAULT 0,
    PRIMARY KEY(format, source, tendency)
  )`).run();
  db.prepare(`CREATE TABLE IF NOT EXISTS arena_practice_tickets (
    ticket TEXT PRIMARY KEY, format TEXT NOT NULL, expires_at INTEGER NOT NULL
  )`).run();
  db.prepare('CREATE INDEX IF NOT EXISTS arena_practice_expiry ON arena_practice_tickets(expires_at)').run();
  db.prepare(`CREATE TABLE IF NOT EXISTS arena_battle_memory (
    format TEXT NOT NULL, source TEXT NOT NULL, seq INTEGER NOT NULL, battle TEXT NOT NULL,
    PRIMARY KEY(format,source,seq)
  )`).run();
}

function validCounters(c, extras = 0) {
  return c !== null && typeof c === 'object' && !Array.isArray(c) &&
    Object.keys(c).length === fields.length + extras &&
    fields.every(k => Object.hasOwn(c,k) && Number.isInteger(c[k]) && c[k] >= 0 && c[k] <= 128) &&
    c.physicalBlocked <= c.physicalFaced && c.energyBlocked <= c.energyFaced;
}

const hasSamples = c => c.physical + c.energy + c.physicalFaced + c.energyFaced > 0;
function validCounts(c) {
  // A decision may precede an interrupted attack, so its outcome need not exist.
  const withChoices = c != null && Object.hasOwn(c,'choices');
  const withBattle = c != null && Object.hasOwn(c,'battle');
  const withTable = c != null && Object.hasOwn(c,'table');
  if (!validCounters(c,Number(withChoices) + Number(withBattle) + Number(withTable)) ||
      (withChoices && !validCounters(c.choices))) return false;
  if (withBattle && (typeof c.battle !== 'string' || !/^[0-7]{1,128}$/.test(c.battle))) return false;
  if (withTable && (!Array.isArray(c.table) || c.table.length !== tableContexts ||
      !c.table.some(Number.isInteger) || !c.table.every(n => n === null || (Number.isInteger(n) && Math.abs(n)<=100)))) return false;
  return hasSamples(c) || (withChoices && hasSamples(c.choices)) || withTable;
}

function recordBattle(db, format, source, battle, add) {
  // Keep only the recent public attack sequence. No chat, card or player identifiers.
  // Index both ends of the window instead of rereading 200 logs on each save.
  const seq = db.prepare(`INSERT INTO arena_battle_memory(format,source,seq,battle)
    SELECT ?,?,COALESCE(MAX(seq),0)+1,? FROM arena_battle_memory
    WHERE format=? AND source=? RETURNING seq`).bind(format,source,battle,format,source).first('seq');
  if (seq > battleLimit) db.prepare('DELETE FROM arena_battle_memory WHERE format=? AND source=? AND seq<=?')
    .bind(format,source,seq-battleLimit).run();

  // Follow the same attacker across intervening opponent turns. Each digit
  // encodes 4 * seat + 2 * energy + blocked. The computer never teaches itself.
  const previous = [];
  const transitions = followUpKeys.map(() => ({sum:0,count:0}));
  for (const digit of battle) {
    const attack = Number(digit), seat = attack >= 4 ? 1 : 0;
    if (source === 'practice' && seat === 1) continue;
    const outcome = attack % 4;
    const prior = previous[seat];
    if (prior) {
      prior.sum += outcome < 2 ? 1 : -1;
      prior.count++;
    }
    previous[seat] = transitions[outcome];
  }
  transitions.forEach(({sum,count}, index) => {
    if (count) add(followUpKeys[index],sum/count);
  });
}

function record(db, format, source, c) {
  // Each match has at most one vote per tendency, regardless of its length.
  // Publish in batches so successive reads never reveal a single game's update.
  const vote = db.prepare(`INSERT INTO arena_learning(format,source,tendency,matches,total)
    VALUES(?,?,?,1,?) ON CONFLICT(format,source,tendency) DO UPDATE SET
      matches=matches+1, total=total+excluded.total,
      published=CASE WHEN (matches+1)%?=0 THEN total+excluded.total ELSE published END`);
  const add = (name, value) => vote.bind(format,source,name,value,batchSize).run();
  const attacks = c.physical + c.energy;
  if (attacks) add('physicalBias', (c.physical - c.energy) / attacks);
  // Same scale as observeCombat: a block contributes +1, a hit contributes -0.4.
  if (c.physicalFaced) add('physicalStops', 1.4 * c.physicalBlocked / c.physicalFaced - .4);
  if (c.energyFaced) add('energyStops', 1.4 * c.energyBlocked / c.energyFaced - .4);
  if (Object.hasOwn(c,'choices')) {
    // Only voluntary choices with both alternatives available. A 50/50 split is neutral.
    const d = c.choices, attacks = d.physical + d.energy;
    if (attacks) add('physicalChoice', (d.physical - d.energy) / attacks);
    if (d.physicalFaced) add('physicalBlockChoice', 2 * d.physicalBlocked / d.physicalFaced - 1);
    if (d.energyFaced) add('energyBlockChoice', 2 * d.energyBlocked / d.energyFaced - 1);
  }
  if (Object.hasOwn(c,'battle')) recordBattle(db,format,source,c.battle,add);
  if (Object.hasOwn(c,'table')) c.table.forEach((vote,i) => {
    if (vote !== null) add(tableKeys[i],vote/100);
  });
  return true;
}

export function readMemory(db, format) {
  if (!formats.includes(format)) throw new RangeError('Invalid Arena format.');
  const estimates = {multiplayer:{}, practice:{}};
  const memory = {physicalBias:0, physicalStops:0, energyStops:0};
  const rows = db.prepare(`SELECT source,tendency,matches,published FROM arena_learning
    WHERE format=? AND matches>=?`).bind(format,batchSize).all().results;
  for (const {source,tendency,matches,published} of rows) {
    const count = matches - matches % batchSize;
    // Four neutral matches temper early estimates.
    estimates[source][tendency] = published / (count + 4);
    // A published neutral preference is different from no decision data yet.
    if (optionalTendencies.includes(tendency)) memory[tendency] = 0;
  }
  function estimate(key) {
    const multiplayer = estimates.multiplayer[key] ?? 0;
    // Client-reported practice can contribute at most a quarter of each signal.
    const practice = estimates.practice[key] ?? multiplayer;
    return Math.round(100 * (.75 * multiplayer + .25 * practice)) / 100 || 0;
  }
  for (const key in memory) memory[key] = estimate(key);
  if (tableKeys.some(key => key in estimates.multiplayer || key in estimates.practice))
    memory.table = tableKeys.map(estimate);
  return memory;
}

export function startPractice(db, format, now = Date.now()) {
  const memory = readMemory(db,format);
  const ticket = crypto.randomUUID();
  db.prepare('DELETE FROM arena_practice_tickets WHERE expires_at<=?').bind(now).run();
  db.prepare('INSERT INTO arena_practice_tickets(ticket,format,expires_at) VALUES(?,?,?)')
    .bind(ticket,format,now+lifetime).run();
  return {ticket,memory};
}

export function finishPractice(db, ticket, counts, now = Date.now()) {
  if (typeof ticket !== 'string' || ticket.length !== 36 || !validCounts(counts)) return false;
  return db.transaction(() => {
    const format = db.prepare(`DELETE FROM arena_practice_tickets
      WHERE ticket=? AND expires_at>? AND expires_at<=? RETURNING format`)
      .bind(ticket,now,now+lifetime-minimumDuration).first('format');
    return !!format && record(db,format,'practice',counts);
  });
}

export function recordMultiplayer(db, counts, format) {
  // Both seats are human, so every blockable attack faced was also thrown.
  if (!formats.includes(format) || !validCounts(counts) ||
      counts.physicalFaced > counts.physical || counts.energyFaced > counts.energy) return false;
  return db.transaction(() => record(db,format,'multiplayer',counts));
}
