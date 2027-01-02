import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, dirname, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateManifest } from './sync-card-assets.mjs';
import { validateAudit } from './site-release.mjs';
import { addRestored, readArchived, readRestored } from './restored-score.mjs';
import { addReplacements, applyReplacements, readReplacements } from './card-replacements.mjs';
import { checkPackageSize } from './package-size.mjs';

const releaseTests = ['tests/card-assets.test.js', 'tests/deployment-assets.test.mjs',
  'tests/game.test.js', 'tests/deck-code.test.js', 'tests/card-pages.test.js'];
const releaseTools = ['tools/deployment/sync-card-assets.mjs', 'tools/deployment/verify-release.mjs'];
const git = (root, args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const blobHash = bytes => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');

// Expand the verified source fragment before the production tree is written.
// This also covers card, news and forum routes built from these HTML shells.
function includeSiteFooter(files) {
  const partial = 'public/footer.html';
  const slot = '<footer class="site-footer" data-shared-footer></footer>';
  const footer = files.get(partial)?.toString('utf8').trim();
  files.delete(partial);
  for (const [path, bytes] of files) {
    if (!path.startsWith('public/') || !path.endsWith('.html')) continue;
    const html = bytes.toString('utf8');
    if (!html.includes('data-shared-footer')) continue;
    if (!footer) throw new Error(`Missing ${partial} for ${path}`);
    if (!html.includes(slot) || html.indexOf('data-shared-footer') !== html.lastIndexOf('data-shared-footer')) {
      throw new Error(`Invalid shared footer placeholder in ${path}`);
    }
    files.set(path, Buffer.from(html.replace(slot, () => footer)));
  }
}

// The audited source stays readable. In the deployed module, repeated SVG
// outlines can share a string literal without changing any card or image.
function compactCatalog(bytes, registry, extras, replacements) {
  const prefix = 'export const catalog = ';
  const source = bytes.toString('utf8').trimEnd();
  if (!source.startsWith(prefix) || !source.endsWith(';')) throw new Error('Unexpected catalog module format');
  const cards = JSON.parse(source.slice(prefix.length, -1));
  if (!Array.isArray(cards)) throw new Error('Expected a catalog array');
  applyReplacements(cards, replacements);
  if (registry) {
    const byId = new Map(cards.map(card => [card.id, card]));
    for (const { id } of registry.cards) {
      const card = byId.get(id);
      if (!card?.image || !card.downloadImage) throw new Error('Unrecognized Restored Score card: ' + id);
      if (card.set !== 'Saiyan Saga' || !(+card.number >= 1 && +card.number <= 200)) extras.push(id);
    }
  }
  const outlineCounts = new Map();
  const json = JSON.stringify(cards, (_key, value) => {
    if (typeof value === 'string' && value.length >= 80 && /^M[-.\d]/.test(value)) {
      outlineCounts.set(value, (outlineCounts.get(value) || 0) + 1);
    }
    return value;
  });
  const outlines = [...outlineCounts.keys()].filter(value => outlineCounts.get(value) > 1);
  if (!outlines.length) return Buffer.from(prefix + json + ';\n');

  const references = new Map(outlines.map((value, i) => [JSON.stringify(value), `outlines[${i}]`]));
  // Match whole JSON strings so escaped quotes and literal-looking rules text
  // stay intact. A matching property name must remain a quoted key.
  const catalog = json.replace(/"(?:[^"\\]|\\.)*"/g, (literal, offset) =>
    json[offset + literal.length] === ':' ? literal : references.get(literal) ?? literal);
  return Buffer.from(`const outlines = ${JSON.stringify(outlines)};\n${prefix}${catalog};\n`);
}

export async function packageRelease(root, output, sourceCommit, { audit, requireArchive = false } = {}) {
  root = resolve(root); output = resolve(output);
  if (output === root || output.startsWith(root + sep)) throw new Error('Release output must be outside the source checkout');
  sourceCommit ||= git(root, ['rev-parse', 'HEAD']).trim();
  if (!/^[a-f0-9]{40}$/.test(sourceCommit)) throw new Error('Use an immutable, full source commit SHA');
  const records = git(root, ['ls-tree', '-r', '-z', sourceCommit]).split('\0').filter(Boolean).map(line => {
    const [meta, path] = line.split('\t'); const [mode, type, oid] = meta.split(' ');
    return { mode, type, oid, path };
  });
  let manifest = { schema: 1, repository: 'Kaoxt/dragonball-ocg', sourceCommit, assets: {} };
  const registry = readRestored(root, records);
  const extras = [];
  const verifiedCards = audit ? validateAudit(audit, records, root) : null;
  const archived = readArchived(root, records);
  const replacements = readReplacements(root, records, archived);
  if (requireArchive && !archived) throw new Error('Missing committed card archive registry');
  if (archived && !registry) throw new Error('Missing Restored Score registry');
  if (archived) manifest.assets = archived;
  const included = new Map();
  let originalBytes = archived ? Object.values(archived).reduce((sum, a) => sum + a.size, 0) : 0;
  for (const record of records) {
    const { path, oid, mode } = record;
    const card = path.startsWith('public/assets/cards/');
    const runtime = path.startsWith('public/') || path.startsWith('src/') || releaseTests.includes(path) || releaseTools.includes(path) ||
      ['package.json', 'package-lock.json', 'wrangler.jsonc'].includes(path);
    if (!runtime) continue;
    if (mode !== '100644' && mode !== '100755') throw new Error(`Unsupported release file: ${path}`);
    if (card && verifiedCards) {
      const asset = verifiedCards[path.slice('public'.length)];
      manifest.assets[path.slice('public'.length)] = asset;
      originalBytes += asset.size;
      continue;
    }
    const bytes = await readFile(resolve(root, path));
    if (blobHash(bytes) !== oid) throw new Error(`Uncommitted or mismatched source: ${path}`);
    originalBytes += bytes.length;
    if (card) {
      const digest = sha256(bytes);
      manifest.assets[path.slice('public'.length)] = { sha256: digest, key: `sha256/${digest}.webp`, size: bytes.length };
    } else included.set(path, path === 'public/cards/catalog.js' ? compactCatalog(bytes, registry, extras, replacements) : bytes);
  }
  includeSiteFooter(included);
  manifest = addRestored(addReplacements(manifest, replacements), registry);
  if (registry && !included.has('public/cards/catalog.js')) throw new Error('Missing Restored Score catalog');
  if (extras.length) {
    const path = 'public/cards/card-view.js';
    const viewer = included.get(path)?.toString();
    const target = 'const extraRestorations=new Set([]);';
    if (!viewer?.includes(target)) throw new Error('Missing Restored Score viewer configuration');
    included.set(path, Buffer.from(viewer.replace(target, 'const extraRestorations=new Set(' + JSON.stringify(extras) + ');')));
  }
  if (registry?.templateIds?.length) {
    const path = 'public/cards/card-view.js';
    const viewer = included.get(path)?.toString();
    const target = 'const originalTemplates=new Set([]);';
    if (!viewer?.includes(target)) throw new Error('Missing Original Template viewer configuration');
    included.set(path, Buffer.from(viewer.replace(target, 'const originalTemplates=new Set(' + JSON.stringify(registry.templateIds) + ');')));
  }
  validateManifest(manifest);
  for (const path of [...releaseTests, ...releaseTools, 'src/card-assets.js']) {
    if (!included.has(path)) throw new Error(`Missing deployment source: ${path}`);
  }
  const config = JSON.parse(included.get('wrangler.jsonc').toString());
  config.assets.run_worker_first = [...new Set([...config.assets.run_worker_first, '/assets/cards/*'])];
  if (config.r2_buckets.some(b => b.binding === 'CARD_ASSETS')) throw new Error('Source config already has a CARD_ASSETS binding; review before packaging');
  config.r2_buckets.push({ binding: 'CARD_ASSETS', bucket_name: 'dragonball-card-assets' });
  included.set('wrangler.jsonc', Buffer.from(JSON.stringify(config, null, 2) + '\n'));
  const pkg = JSON.parse(included.get('package.json').toString());
  pkg.scripts = {
    dev: 'wrangler dev',
    test: `node tools/deployment/verify-release.mjs && node --test ${releaseTests.join(' ')}`,
    check: 'wrangler deploy --dry-run',
    deploy: 'node tools/deployment/sync-card-assets.mjs && wrangler deploy',
  };
  included.set('package.json', Buffer.from(JSON.stringify(pkg, null, 2) + '\n'));
  // validateManifest guarantees that each storage key is derived from its SHA-256.
  // Keep the complete upload manifest, without duplicating those keys in the Worker.
  const runtimeAssets = Object.fromEntries(Object.entries(manifest.assets)
    .map(([path, {sha256, size}]) => [path, {sha256, size}]));
  included.set('src/card-assets-manifest.json', Buffer.from(JSON.stringify(runtimeAssets) + '\n'));
  included.set('deployment/card-assets.json', Buffer.from(JSON.stringify(manifest) + '\n'));
  included.set('public/release-version.json', Buffer.from(JSON.stringify({schema: 1, source: sourceCommit, cardSource: sourceCommit}) + '\n'));
  included.set('.gitignore', Buffer.from('node_modules/\n.wrangler/\n.dev.vars\n.env*\n'));
  included.set('README.md', Buffer.from(`# Dragon Ball production package\n\nGenerated from [${sourceCommit}](https://github.com/Kaoxt/dragonball-ocg/commit/${sourceCommit}).\n\nDo not edit this branch directly. The source repository tracks approved image references. Historical assets remain in the separate backup and private R2 archive. New Restored Score masters and proofs remain in the private Drive archive. See \`docs/small-deployments.md\` on the source branch. The private R2 bucket serves original image bytes at unchanged URLs.\n\nCloudflare build command: \`npm ci --include=optional && npm test && npm run check\`. Deploy command: \`npm run deploy\`. Production branch: \`cloudflare-production\`. Disable builds for other branches. Keep \`SKIP_DEPENDENCY_INSTALL=1\`.\n`));
  const bytes = [...included.values()].reduce((sum, b) => sum + b.length, 0);
  checkPackageSize(bytes);
  await mkdir(output, { recursive: false });
  for (const [path, contents] of included) {
    await mkdir(dirname(resolve(output, path)), { recursive: true });
    await writeFile(resolve(output, path), contents);
  }
  return { sourceCommit, output, files: included.size, bytes, cardFiles: Object.keys(manifest.assets).length,
    cardBytes: Object.values(manifest.assets).reduce((sum, a) => sum + a.size, 0), originalRuntimeBytes: originalBytes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  if (!process.argv[2]) throw new Error('Usage: node tools/deployment/package-release.mjs /absolute/output [source-commit] [verified-audit]');
  const audit = process.argv[4] ? JSON.parse(await readFile(process.argv[4], 'utf8')) : undefined;
  packageRelease(root, resolve(process.argv[2]), process.argv[3], { audit, requireArchive: true }).then(result => console.log(JSON.stringify(result, null, 2)))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
