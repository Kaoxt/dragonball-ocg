// This directory is transient. Room credentials, decks and game state never
// leave the GameRoom, and only an internal RPC can publish a table.
const lifetime = 120_000;
export const inviteLifetime = 7 * 86_400_000;

export function arenaLobbySchema(db) {
  db.prepare(`CREATE TABLE IF NOT EXISTS arena_lobby (
    id TEXT PRIMARY KEY, host TEXT NOT NULL, format TEXT NOT NULL,
    opened_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
  )`).run();
  db.prepare('CREATE INDEX IF NOT EXISTS arena_lobby_expiry ON arena_lobby(expires_at)').run();
  if (!db.prepare('PRAGMA table_info(arena_lobby)').all().results.some(col => col.name === 'avatar_url'))
    db.prepare("ALTER TABLE arena_lobby ADD COLUMN avatar_url TEXT NOT NULL DEFAULT ''").run();
  // Private invitations outlive the short heartbeat used for the public list.
  db.prepare(`CREATE TABLE IF NOT EXISTS arena_invites (
    id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, expires_at INTEGER NOT NULL
  )`).run();
  db.prepare('CREATE INDEX IF NOT EXISTS arena_invite_expiry ON arena_invites(expires_at)').run();
}

function checkRoomId(id) {
  if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id)) throw new Error('Invalid Arena room ID.');
}

export function inviteCode(value) {
  const code = typeof value === 'string' ? value.trim() : '';
  return /^[A-Za-z0-9]{6}$/.test(code) ? code.toUpperCase() : null;
}

function randomCode() {
  // Reject out-of-range values so each six-character base-36 code is equally likely.
  const value = new Uint32Array(1);
  do { crypto.getRandomValues(value); } while (value[0] >= 36 ** 6);
  return value[0].toString(36).toUpperCase().padStart(6, '0');
}

export function setArenaInvite(db, id, requestedCode = null, now = Date.now()) {
  checkRoomId(id);
  const custom = inviteCode(requestedCode);
  if (requestedCode !== null && !custom) throw new Error('Use six letters or numbers for the invite code.');
  db.prepare('DELETE FROM arena_invites WHERE expires_at <= ?').bind(now).run();
  const existing = custom || db.prepare('SELECT code FROM arena_invites WHERE id=?').bind(id).first('code');
  // Claim the new code and retire the old one in a single statement. A conflict
  // leaves both rooms unchanged, even when a host is editing an existing code.
  const claim = db.prepare(`INSERT INTO arena_invites(id, code, expires_at)
    SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM arena_invites WHERE code=? AND id<>?)
    ON CONFLICT(id) DO UPDATE SET code=excluded.code, expires_at=excluded.expires_at`);
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = existing || randomCode();
    if (claim.bind(id, code, now + inviteLifetime, code, id).run().meta.changes) return code;
    if (custom) return null;
  }
  throw new Error('Unable to create an invite code. Please try again.');
}

export function resolveArenaInvite(db, value, now = Date.now()) {
  const code = inviteCode(value);
  if (!code) return null;
  return db.prepare('SELECT id FROM arena_invites WHERE code=? AND expires_at>?').bind(code, now).first('id');
}

export function clearArenaInvite(db, id) {
  checkRoomId(id);
  db.prepare('DELETE FROM arena_invites WHERE id=?').bind(id).run();
}

export function setArenaTable(db, id, table, now = Date.now()) {
  checkRoomId(id);
  if (!table) {
    db.prepare('DELETE FROM arena_lobby WHERE id=?').bind(id).run();
    return;
  }
  if (!['z','expanded','gt'].includes(table.format) || typeof table.host !== 'string' || !table.host.trim())
    throw new Error('Invalid Arena table.');
  // Prune on writes so abandoned entries never accumulate, even without a reader.
  db.prepare('DELETE FROM arena_lobby WHERE expires_at <= ?').bind(now).run();
  db.prepare(`INSERT INTO arena_lobby(id, host, format, avatar_url, opened_at, expires_at) VALUES(?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET host=excluded.host, format=excluded.format,
      avatar_url=excluded.avatar_url, expires_at=excluded.expires_at`)
    .bind(id, table.host.trim().slice(0,24), table.format, table.avatarUrl || '', now, now + lifetime).run();
}

export function listArenaTables(db, now = Date.now()) {
  return db.prepare(`SELECT id, host, format, avatar_url AS avatarUrl, opened_at AS openedAt FROM arena_lobby WHERE expires_at > ?
    ORDER BY opened_at DESC, id LIMIT 100`).bind(now).all().results;
}
