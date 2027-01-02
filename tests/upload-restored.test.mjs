import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import qa from '../tools/original-template-qa/gate.cjs';
import test from 'node:test';
import { registerRestored } from '../tools/deployment/upload-restored.mjs';
import { transferTemplates } from '../tools/deployment/upload-original-template.mjs';

// Solid white lossless WebPs, available in the sparse checkout before npm ci.
const display = Buffer.from('UklGRmgAAABXRUJQVlA4TFwAAAAvI8RyAQfQ//73v/8BA2nbzL/97U9E/zP85z//+c9//vOf//znP//5z3/+85///Oc///nPf/7zn//85z//+c9//vOf//znP//5z3/+85///Oc///nPf/7zn/9VAQ==', 'base64');
const download = Buffer.from('UklGRpQBAABXRUJQVlA4TIcBAAAvw8lqAwfQ//73v/8BAUnS//9kRP8z/vOf//znP//5z3/+85///Oc///nPf/7zn//85z//+c9//vOf//znP//5z3/+85///Oc///nPf/7zn//85z//+c9//vOf//znP//5z3/+85///Oc///nPf/7zn//85z//+c9//vOf//znP//5z3/+85///Oc///nPf/7zn//85z//+c9//vOf//znP//5z3/+85///Oc///nPf/7zn//85z//+c9//vOf//znP//5z3/+85///Oc///nPf/7zn//85z//+c9//vOf//znP//5z3/+85///Oc///nPf/7zn//85z//+c9//vOf//znP//5z3/+85///Oc///nPf/7zn//85z//+c9//vOf//znP//5z3/+85///Oc///nPf/7zn//85z//+c9//vOf//znP//5z3/+85///Oc///nPf/7zn//85z//+c9//vOf//znP//5z3/+85///Oc///nPf/7zn//85z//+c9//vOf/1cBAA==', 'base64');
const id = 'saiyan-201-fixture';
const checksum = bytes => createHash('sha256').update(bytes).digest('hex');
const approved = (bytes, width, height) => ({
  sha256: checksum(bytes), bytes: bytes.length, width, height, lossless: true,
});

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'restore-upload-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const registry = join(dir, 'restored-score.json');
  const exportsDir = join(dir, 'exports');
  await mkdir(join(exportsDir, 'downloads'), { recursive: true });
  await writeFile(join(exportsDir, id + '.webp'), display);
  await writeFile(join(exportsDir, 'downloads', id + '.webp'), download);
  const before = JSON.stringify({ schema: 1, cards: [] });
  await writeFile(registry, before);
  const proof = { cards: [{ id, display: approved(display, 1060, 1484), download: approved(download, 2500, 3500) }] };
  const objects = new Map(), writes = [];
  const storage = {
    get: async key => objects.get(key) ?? null,
    put: async (key, bytes, type) => {
      assert.equal(type, 'image/webp');
      assert.equal(key, 'sha256/' + checksum(bytes) + '.webp');
      writes.push(key);
      objects.set(key, bytes);
    },
  };
  const run = options => registerRestored({ registry, exportsDir, proof, catalog: [{ id }], storage, ...options });
  return { run, proof, registry, objects, writes, storage, before, read: () => readFile(registry, 'utf8') };
}

test('dry runs preflight both files and refuse a broken pair before any writes', async t => {
  const f = await fixture(t);
  await f.run();
  const card = f.proof.cards[0];
  await assert.rejects(f.run({ mode: '--upload', catalog: [] }), /Unknown catalog/);
  card.download.lossless = false;
  await assert.rejects(f.run({ mode: '--upload' }), /lossless/);
  card.download.lossless = true;
  card.download.sha256 = 'a'.repeat(64);
  await assert.rejects(f.run({ mode: '--upload' }), /checksum/);
  assert.deepEqual(f.writes, []);
  assert.equal(await f.read(), f.before);
});

test('a failed read-back leaves the registry untouched and resuming reuses verified objects', async t => {
  const f = await fixture(t);
  const get = f.storage.get;
  const key = 'sha256/' + checksum(download) + '.webp';
  f.storage.get = async k => k === key && f.objects.has(k) ? Buffer.from('damaged') : get(k);
  await assert.rejects(f.run({ mode: '--upload' }), /checksum/);
  assert.equal(await f.read(), f.before);
  await assert.rejects(f.run({ mode: '--upload' }), /checksum/);
  f.storage.get = get;
  await f.run({ mode: '--upload' });
  const after = await f.read();
  const record = bytes => ({ sha256: checksum(bytes), size: bytes.length });
  assert.deepEqual(JSON.parse(after), { schema: 1, cards: [{ id, display: record(display), download: record(download) }] });
  await f.run({ mode: '--upload' });
  assert.equal(f.writes.length, 2);
  f.proof.cards[0].display.sha256 = 'b'.repeat(64);
  await assert.rejects(f.run({ mode: '--upload' }), /Refusing to replace/);
  assert.equal(await f.read(), after);
});

test('adoption verifies exact public paths and hashes without R2 credentials or local files', async t => {
  const f = await fixture(t);
  const origin = 'https://dragonballocg.com/assets/cards/restored/';
  const urls = new Map([[origin + id + '.webp', display], [origin + 'downloads/' + id + '.webp', download]]);
  const run = () => f.run({ mode: '--adopt-live', storage: undefined, exportsDir: undefined,
    fetcher: async (url, init) => {
      assert.equal(init.redirect, 'error');
      assert.ok(urls.has(url));
      return new Response(urls.get(url));
    },
  });
  await run();
  const after = await f.read();
  assert.equal(JSON.parse(after).cards.length, 1);
  urls.set(origin + id + '.webp', download);
  await assert.rejects(run(), /checksum/);
  assert.equal(await f.read(), after);
});

test('a concurrent change to the registry survives an otherwise successful upload', async t => {
  const f = await fixture(t);
  const put = f.storage.put;
  const concurrent = f.before + '\n';
  f.storage.put = async (...args) => {
    await put(...args);
    await writeFile(f.registry, concurrent);
  };
  await assert.rejects(f.run({ mode: '--upload' }), /Registry changed/);
  assert.equal(await f.read(), concurrent);
});

const previousPair = id => ({
  id,
  display: { sha256: checksum('old display'), size: 100 },
  download: { sha256: checksum('old download'), size: 200 },
});

test('replacement preflights without writes and changes only the pinned pair after verified read-back', async t => {
  const f = await fixture(t);
  const other = previousPair('saiyan-202-other');
  const before = JSON.stringify({ schema: 1, cards: [previousPair(id), other] });
  await writeFile(f.registry, before);
  const replaceFrom = { schema: 1, cards: [previousPair(id)] };
  await assert.rejects(f.run(), /Refusing to replace/);
  await f.run({ replaceFrom });
  assert.deepEqual(f.writes, []);
  assert.equal(await f.read(), before);

  const upload = () => f.run({ mode: '--upload', replaceFrom });
  const key = 'sha256/' + checksum(download) + '.webp';
  f.objects.set(key, Buffer.from('damaged'));
  await assert.rejects(upload(), /checksum/);
  assert.equal(await f.read(), before);
  f.objects.delete(key);
  await upload();
  const record = bytes => ({ sha256: checksum(bytes), size: bytes.length });
  assert.deepEqual(JSON.parse(await f.read()).cards, [{ id, display: record(display), download: record(download) }, other]);
  await assert.rejects(upload(), /baseline differs/);
  assert.equal(f.writes.length, 2);
});

test('replacement requires an exact registered baseline for every proof, without adoption or additions', async t => {
  const f = await fixture(t);
  const old = previousPair(id);
  const before = JSON.stringify({ schema: 1, cards: [old] });
  await writeFile(f.registry, before);
  const replace = (cards, options) => f.run({ mode: '--upload', replaceFrom: { schema: 1, cards }, ...options });
  await assert.rejects(replace([old], { mode: '--adopt-live' }), /Cannot replace artwork/);
  await assert.rejects(replace([old], { catalog: [] }), /Unknown catalog/);
  await assert.rejects(replace([]), /proof card IDs/);
  await assert.rejects(replace([previousPair('other')]), /proof card IDs/);
  await assert.rejects(replace([old, old]), /Duplicate/);
  await assert.rejects(replace([{ id, display: old.display }]), /Invalid Restored Score/);
  await assert.rejects(replace([{ ...old, display: { ...old.display, size: 101 } }]), /baseline differs/);
  await assert.rejects(replace([{ ...old, download: { ...old.download, sha256: checksum('other') } }]), /baseline differs/);
  const cards = [old, previousPair('new')];
  const proof = { cards: cards.map(({ id }) => ({ ...f.proof.cards[0], id })) };
  await assert.rejects(replace(cards, { catalog: cards, proof }), /baseline differs/);
  assert.deepEqual(f.writes, []);
  assert.equal(await f.read(), before);
});

test('the pinned Saiyan restorations cannot be replaced through the registry', async t => {
  const f = await fixture(t);
  for (const id of ['saiyan-001-first', 'saiyan-150-middle', 'saiyan-200-last']) {
    const replaceFrom = { schema: 1, cards: [previousPair(id)] };
    await writeFile(f.registry, JSON.stringify(replaceFrom));
    const proof = { cards: [{ ...f.proof.cards[0], id }] };
    await assert.rejects(f.run({ mode: '--upload', replaceFrom, proof, catalog: [{ id }] }), /pinned/);
    assert.deepEqual(JSON.parse(await f.read()), replaceFrom);
  }
  assert.deepEqual(f.writes, []);
});

async function templateFixture(t) {
  const { registry: path, storage, objects, writes } = await fixture(t);
  const directory = join(path, '..');
  const card = { id };
  const manifest = { repository: 'Kaoxt/dragonball-ocg', bucket: 'dragonball-card-assets', items: [] };
  for (const [field, bytes, folder, base] of [['display', display, 'display', ''], ['download', download, 'hd', 'downloads/']]) {
    const source = folder + '/' + id + '.webp';
    await mkdir(join(directory, folder));
    await writeFile(join(directory, source), bytes);
    const sha256 = checksum(bytes);
    card[field] = { sha256, size: bytes.length };
    const url = '/assets/cards/restored/' + base + 'original-template-' + id + '.webp';
    manifest.items.push({ id, source, url, key: 'sha256/' + sha256 + '.webp', ...card[field] });
  }
  const registry = { schema: 1, cards: [card] };
  const score = { schema: 1, cards: [{ ...card, display: { ...card.display, sha256: 'a'.repeat(64) } }] };
  const inputs = { directory, manifest, registry, score, storage };
  const run = (mode, options) => transferTemplates({ ...inputs, mode, ...options });
  return { directory, run, manifest, objects, writes, inputs };
}

// Keep the white test images and their evidence entirely inside the temporary
// fixture. Exercise the real upload hook without adding test receipts to Git.
async function reviewedTemplateFixture(t) {
  const { inputs, objects, writes, manifest, directory } = await templateFixture(t);
  const tools = join(directory, 'tools');
  const receipts = join(tools, 'original-template-qa', 'receipts');
  await mkdir(receipts, { recursive: true });
  await mkdir(join(tools, 'deployment'));
  for (const file of [
    'deployment/upload-original-template.mjs', 'deployment/restored-score.mjs',
    'deployment/sync-card-assets.mjs', 'deployment/card-replacements.mjs',
    'original-template-qa/gate.cjs', 'original-template-qa/blocked.json',
  ]) await copyFile(new URL('../tools/' + file, import.meta.url), join(tools, file));
  const uploader = await import(pathToFileURL(join(tools, 'deployment/upload-original-template.mjs')));
  const run = (mode, options) => uploader.transferTemplates({ ...inputs, mode, ...options });
  const master = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="white"/></svg>';
  await mkdir(join(directory, 'masters'));
  await mkdir(join(directory, 'site'));
  await writeFile(join(directory, 'masters', id + '.svg'), master);
  const hashes = { master: checksum(master), display: checksum(display), hd: checksum(download), print: checksum(display) };
  const card = { id, hashes, fingerprint: qa.cardFingerprint(id, hashes), portrait: 'none', findings: [],
    headshot: true, mainArt: true, frame: true, legibility: true, notes: 'Solid white test fixture without a portrait.' };
  const receipt = { schema: 1, policy: 'original-template-v1', reviewer: 'unit test only',
    cards: [card], batchFingerprint: qa.batch([card]) };
  const proof = join(receipts, receipt.batchFingerprint + '.json');
  await assert.rejects(run('--upload'), /qa-receipt.json/);
  await writeFile(join(directory, 'site', 'qa-receipt.json'), JSON.stringify(receipt));
  await assert.rejects(run('--upload'), /ENOENT/);
  await writeFile(proof, JSON.stringify({ ...receipt, reviewer: 'different' }));
  await assert.rejects(run('--upload'), /evidence does not match/);
  assert.equal(writes.length, 0);
  await writeFile(proof, JSON.stringify(receipt));
  return { run, objects, writes, manifest };
}

test('Original Template upload validates both exports and refuses redirected storage or missing fallbacks', async t => {
  const { directory, run, manifest, writes } = await templateFixture(t);
  assert.equal((await run()).remoteVerified, 0);
  await assert.rejects(run('--upload', { score: {schema: 1, cards: []} }), /fallback/);
  for (const change of [
    { bucket: 'other' }, { repository: 'other' }, { items: manifest.items.slice(1) },
    { items: [...manifest.items, manifest.items[0]] },
    ...[{ key: 'unexpected' }, { source: '../other.webp' }, { url: '/other' }].map(obj =>
      ({ items: [manifest.items[0], { ...manifest.items[1], ...obj }] })),
  ]) await assert.rejects(run('--upload', { manifest: { ...manifest, ...change } }), /registry|manifest|pair/);
  await writeFile(join(directory, manifest.items[1].source), display);
  await assert.rejects(run('--upload'), /checksum/);
  assert.deepEqual(writes, []);
});

test('Original Template uploads only absent objects and refuses corrupt R2 readbacks without overwriting', async t => {
  const { run, objects, writes, manifest } = await reviewedTemplateFixture(t);
  await assert.rejects(run('--verify'), /Missing R2/);
  assert.equal(writes.length, 0);
  assert.equal((await run('--upload')).uploaded, 2);
  assert.equal((await run('--upload')).uploaded, 0);
  assert.equal((await run('--verify')).remoteVerified, 2);
  objects.set(manifest.items[0].key, Buffer.from('damaged'));
  await assert.rejects(run('--upload'), /checksum/);
  const storage = { get: async key => objects.get(key) || null, put: async key => objects.set(key, display) };
  objects.clear();
  await assert.rejects(run('--upload', { storage }), /checksum/);
  assert.equal(writes.length, 2);
});
