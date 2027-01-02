import {execFileSync} from 'node:child_process';
import {copyFile, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {pathToFileURL} from 'node:url';
import {replacementPath} from './card-replacements.mjs';
import {packageRelease} from './package-release.mjs';
import {gitManifest, registryPath, templatePath} from './restored-score.mjs';
import {compareInputs, sourceRecords} from './site-release.mjs';
import {validateManifest} from './sync-card-assets.mjs';

const registries = [templatePath, registryPath, replacementPath];
const manifestPath = 'deployment/card-assets.json';
const markerPath = 'public/release-version.json';
// Only these generated files can cross from the source checkout to the verified site.
const imageFiles = [
  manifestPath, 'src/card-assets-manifest.json', 'public/cards/catalog.js', 'public/cards/card-view.js',
];
const sha = value => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value);
const git = (cwd, ...args) => execFileSync('git', args, {cwd, encoding:'utf8', maxBuffer:32*1024*1024});
const json = (cwd, ref, path) => JSON.parse(git(cwd, 'show', ref + ':' + path));
const diff = (cwd, from, to) => git(cwd, 'diff', '--no-renames', '--name-only', '-z', from, to, '--').split('\0').filter(Boolean);

// The running website stays pinned, including its HTML, Arena and deck code.
// Card data, rendering, routing, packaging and verification must be the same.
function imageInput(path) {
  return (path.startsWith('tools/') && !path.startsWith('tools/site-revisions/')) ||
    path.startsWith('.github/workflows/') || path.startsWith('public/assets/cards/') ||
    (path.startsWith('public/cards/') && path !== 'public/cards/index.html') ||
    /^src\/(?:card-|worker\.|gt-composite\.)/.test(path) ||
    ['package.json','package-lock.json','wrangler.jsonc'].includes(path);
}

export function imagePlan(root, before, source, marker, manifest) {
  if (![before, source, marker?.source, marker?.cardSource].every(sha) || marker.schema !== 1 ||
      marker.cardSource !== manifest.sourceCommit ||
      (marker.source !== marker.cardSource && marker.imageOnly !== true)) {
    throw new Error('Invalid or incompatible production baseline');
  }
  const changes = diff(root, before, source);
  if (!changes.length || !changes.every(path => registries.includes(path))) return null;
  const prior = sourceRecords(root, before).records;
  const next = sourceRecords(root, source).records;
  for (const path of registries) {
    for (const records of [prior, next]) {
      const file = records.find(entry => entry.path === path);
      if (file?.type !== 'blob' || file.mode !== '100644') return null;
    }
  }
  // Refuse to carry along an earlier unpublished registry edit or a shared change.
  if (diff(root, marker.cardSource, before).some(path => registries.includes(path)) ||
      diff(root, marker.source, source).some(path => !registries.includes(path) && imageInput(path))) return null;
  gitManifest(root, prior, validateManifest(manifest));
  // A matching proof already gives the ordinary publisher its short path.
  if (!compareInputs(sourceRecords(root, marker.source).records, next).length) return null;

  const ids = new Set();
  const key = card => JSON.stringify([card.id, card.variant]);
  let pairs = 0;
  for (const path of changes) {
    const old = new Map(json(root, before, path).cards.map(card => [key(card), card]));
    for (const card of json(root, source, path).cards) {
      if (!isDeepStrictEqual(old.get(key(card)), card)) {
        ids.add(card.id);
        pairs++;
      }
      old.delete(key(card));
    }
    // Removals, including rollbacks, stay in the standard release.
    if (old.size) return null;
  }
  return pairs ? {cards:ids.size, pairs} : null;
}

export function currentBatch(root, source, latest) {
  if (![source, latest].every(sha)) throw new Error('Expected pinned main revisions');
  return source === latest || !diff(root, source, latest).some(imageInput);
}

function pin(root, ref) {
  if (!sha(ref)) throw new Error('Expected a pinned source commit');
  try { git(root, 'cat-file', '-e', ref + '^{commit}'); }
  catch { git(root, 'fetch', '--quiet', '--no-tags', '--depth=1', '--filter=blob:none', 'origin', ref); }
}

async function liveMarker(expected) {
  const response = await fetch('https://dragonballocg.com/release-version.json',
    {cache:'no-store', redirect:'error', signal:AbortSignal.timeout(15000)});
  return response.ok && isDeepStrictEqual(await response.json(), expected);
}

// Regenerate the registries using the ordinary packager, but never publish its
// application tree. Tests and Cloudflare build the pinned production tree plus
// exactly these five files. No source commit is marked as fully audited here.
export async function prepareImages(root, production, before, source, base, output, isLive = liveMarker) {
  if (!sha(base) || git(production, 'rev-parse', 'HEAD').trim() !== base ||
      git(root, 'rev-parse', 'HEAD').trim() !== source) throw new Error('Release checkout moved');
  const marker = json(production, base, markerPath);
  for (const ref of new Set([before, marker.source, marker.cardSource])) pin(root, ref);
  const plan = imagePlan(root, before, source, marker, json(production, base, manifestPath));
  if (!plan || !await isLive(marker)) return null;
  await packageRelease(root, output, source, {requireArchive:true});
  for (const path of [...imageFiles, markerPath]) {
    if (!/^100644 blob /.test(git(production, 'ls-tree', base, '--', path))) throw new Error('Missing production file: ' + path);
  }
  for (const path of imageFiles) await copyFile(join(output,path), join(production,path));
  await writeFile(join(production,markerPath), JSON.stringify({
    schema:1, source:marker.source, cardSource:source, imageOnly:true,
  }) + '\n');
  return plan;
}

async function run([action, source, base, directory, before]) {
  const root = process.cwd();
  if (action === 'prepare') {
    const production = resolve(directory);
    if (before === '0'.repeat(40)) return;
    const plan = await prepareImages(root, production, before, source, base, join(process.env.RUNNER_TEMP,'generated'));
    if (!plan) {
      console.log('The standard release workflow will handle this push.');
      return;
    }
    const summary = 'Checked registry changes for ' + plan.cards + ' cards (' + plan.pairs +
      ' display/HD pairs) against verified production ' + base + '.';
    console.log(summary);
    await writeFile(process.env.GITHUB_STEP_SUMMARY, summary + '\n', {flag:'a'});
    await writeFile(process.env.GITHUB_OUTPUT, 'eligible=true\n', {flag:'a'});
    return;
  }
  if (action === 'check-tip') {
    const latest = git(root, 'ls-remote', '--exit-code', 'origin', 'refs/heads/main').split(/\s/)[0];
    pin(root, latest);
    if (currentBatch(root, source, latest) && await liveMarker(json(directory,base,markerPath))) {
      await writeFile(process.env.GITHUB_OUTPUT, 'current=true\n', {flag:'a'});
    } else console.log('Card inputs or live production changed. Deferring to the current release.');
    return;
  }
  throw new Error('Expected prepare or check-tip');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  run(process.argv.slice(2)).catch(error => {console.error(error.message); process.exitCode = 1;});
}
