import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { database } from '../src/community/database.js';
import {
  arenaLobbySchema, setArenaTable, listArenaTables,
  setArenaInvite, resolveArenaInvite, clearArenaInvite
} from '../src/community/arena-lobby.js';

const first = 'a'.repeat(32), second = 'b'.repeat(32);
const week = 7 * 86_400_000;

function registry(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  const db = database({sql:{exec(query, ...args) {
    const rows = sql.prepare(query).all(...args);
    return {toArray:() => rows};
  }}});
  arenaLobbySchema(db);
  return db;
}

test('generated invitations survive a restart without disclosing codes in the lobby', t => {
  const db = registry(t);
  const code = setArenaInvite(db, first);
  assert.match(code, /^[A-Z0-9]{6}$/);
  arenaLobbySchema(db);
  assert.equal(setArenaInvite(db, first), code);
  assert.equal(resolveArenaInvite(db, code), first);
  assert.deepEqual(listArenaTables(db), []);
  const openedAt = Date.now();
  setArenaTable(db, first, {host:'Host', format:'expanded'},openedAt);
  assert.deepEqual(listArenaTables(db).map(row => ({...row})), [{id:first, host:'Host', format:'expanded', avatarUrl:'', openedAt}]);
  setArenaTable(db, first, null);
  assert.equal(resolveArenaInvite(db, code), first);
});

test('generation retries out-of-range draws and collisions without displacing an existing room', t => {
  const db = registry(t);
  setArenaInvite(db, first, '000000');
  const draws = [36 ** 6, 0, 35, 36 ** 6 - 1];
  t.mock.method(crypto, 'getRandomValues', value => {
    assert.ok(draws.length);
    value[0] = draws.shift();
    return value;
  });
  assert.equal(setArenaInvite(db, second), '00000Z');
  assert.equal(resolveArenaInvite(db, '000000'), first);
  assert.equal(resolveArenaInvite(db, '00000z'), second);
  assert.equal(setArenaInvite(db, 'c'.repeat(32)), 'ZZZZZZ');
  assert.deepEqual(draws, []);
});

test('custom codes are case insensitive, preserve leading zeros, and rotate atomically', t => {
  const db = registry(t);
  assert.equal(setArenaInvite(db, first, '  GoHaN2  '), 'GOHAN2');
  assert.equal(setArenaInvite(db, first, 'gohan2'), 'GOHAN2');
  assert.equal(setArenaInvite(db, second, '001230'), '001230');
  assert.equal(setArenaInvite(db, first, '001230'), null);
  assert.equal(setArenaInvite(db, second, 'goHAN2'), null);
  assert.equal(resolveArenaInvite(db, '  gohan2 '), first);
  assert.equal(resolveArenaInvite(db, '001230'), second);
  assert.equal(setArenaInvite(db, first, 'Vegeta'), 'VEGETA');
  assert.equal(resolveArenaInvite(db, 'GOHAN2'), null);
  assert.equal(resolveArenaInvite(db, 'vegeta'), first);
  clearArenaInvite(db, first);
  assert.equal(resolveArenaInvite(db, 'vegeta'), null);
  assert.equal(setArenaInvite(db, second, 'Vegeta'), 'VEGETA');
  clearArenaInvite(db, first);
  assert.equal(resolveArenaInvite(db, 'vegeta'), second);
});

test('invalid inputs cannot rotate or resolve existing codes', t => {
  const db = registry(t);
  setArenaInvite(db, first, 'ABC123');
  for (const invalid of ['', 'ABC12', 'ABC1234', 'AB 123', 'ABC*23', 'ße123', 'ＡBC123', ['ABC123'], 123456]) {
    assert.throws(() => setArenaInvite(db, first, invalid), /six letters or numbers/);
    assert.equal(resolveArenaInvite(db, invalid), null);
  }
  assert.throws(() => setArenaInvite(db, 'invalid'), /room ID/);
  assert.throws(() => clearArenaInvite(db, [first]), /room ID/);
  assert.equal(resolveArenaInvite(db, 'ABC123'), first);
});

test('expired entries no longer resolve and are pruned on the next claim', t => {
  const db = registry(t);
  setArenaInvite(db, first, 'ABC123', 0);
  assert.equal(resolveArenaInvite(db, 'ABC123', week - 1), first);
  assert.equal(resolveArenaInvite(db, 'ABC123', week), null);
  assert.equal(setArenaInvite(db, second, 'ABC123', week), 'ABC123');
  assert.equal(resolveArenaInvite(db, 'ABC123', week), second);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM arena_invites').first('n'), 1);
});
