import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { restoredAssets } from './restored-score.mjs';
import { cloudflareStorage, verifyRestoredImage } from './sync-card-assets.mjs';

const bucket = 'dragonball-card-assets';
const repository = 'Kaoxt/dragonball-ocg';

// Treat the kit as data. Derive every local path, public URL and private
// storage key from the reviewed registries. Never patch a Score original.
export async function transferTemplates({ directory, manifest, registry, score, storage, mode = '--dry-run' }) {
  if (!['--dry-run', '--verify', '--upload'].includes(mode)) throw new Error('Unknown transfer mode');
  if (manifest?.repository !== repository || manifest.bucket !== bucket ||
      !Array.isArray(manifest.items) || !manifest.items.length) throw new Error('Invalid template manifest');
  restoredAssets(registry);
  restoredAssets(score);
  const fallback = new Set(score.cards.map(c => c.id));
  const templates = new Map(registry.cards.map(c => [c.id, c]));
  const ids = new Set(manifest.items.map(item => item.id));
  const todo = new Map();
  for (const id of ids) {
    if (!templates.has(id) || !fallback.has(id) || fallback.has('original-template-' + id)) {
      throw new Error('Unregistered template or missing Score fallback');
    }
    for (const [side, folder, base] of [['display', 'display', ''], ['download', 'hd', 'downloads/']]) {
      const { sha256, size } = templates.get(id)[side];
      const url = '/assets/cards/restored/' + base + 'original-template-' + id + '.webp';
      todo.set(url, { id, url, source: folder + '/' + id + '.webp', key: 'sha256/' + sha256 + '.webp', sha256, size });
    }
  }
  const files = [];
  for (const item of manifest.items) {
    const expected = todo.get(item.url);
    if (!expected || !isDeepStrictEqual(item, expected)) throw new Error('Manifest differs from the approved registry');
    files.push(expected);
    todo.delete(item.url);
  }
  if (todo.size) throw new Error('Incomplete template pair');
  async function local(item) {
    const data = await readFile(join(directory, item.source));
    verifyRestoredImage(item.url, data, item);
    return data;
  }
  for (const item of files) await local(item);
  if (mode === '--upload') {
    const { default: qa } = await import('../original-template-qa/gate.cjs');
    const receipt = qa.json(join(directory, 'site', 'qa-receipt.json'));
    qa.verifyKit(directory, manifest, receipt);
    const proof = new URL('../original-template-qa/receipts/' + receipt.batchFingerprint + '.json', import.meta.url);
    if (!isDeepStrictEqual(qa.json(proof), receipt)) throw new Error('Review evidence does not match this upload');
  }
  let uploaded = 0;
  if (mode !== '--dry-run') {
    for (const item of files) {
      let remote = await storage.get(item.key);
      if (remote === null && mode === '--upload') {
        await storage.put(item.key, await local(item), 'image/webp');
        uploaded++;
        remote = await storage.get(item.key);
      }
      if (!remote) throw new Error('Missing R2 object for ' + item.url);
      verifyRestoredImage(item.url, remote, item);
    }
  }
  return { mode, pairs: ids.size, uploaded, remoteVerified: mode === '--dry-run' ? 0 : files.length };
}

async function main([mode, directory, ...extra]) {
  if (!directory || extra.length || !['--dry-run', '--upload', '--verify'].includes(mode)) {
    throw new Error('Usage: node tools/deployment/upload-original-template.mjs --dry-run|--upload|--verify <extracted kit>');
  }
  const json = async path => JSON.parse(await readFile(path, 'utf8'));
  const registry = await json(new URL('./original-template.json', import.meta.url));
  const score = await json(new URL('./restored-score.json', import.meta.url));
  const manifest = await json(join(directory, 'site', 'r2-manifest.json'));
  const storage = mode === '--dry-run' ? undefined : cloudflareStorage({
    accountId: 'c258dd1982f4b993816f209b2b7b57b5', bucket, token: process.env.CLOUDFLARE_API_TOKEN,
  });
  console.log(await transferTemplates({ directory, manifest, registry, score, mode, storage }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
}
