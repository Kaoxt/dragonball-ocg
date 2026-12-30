import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { cardStorageKey } from '../../src/card-assets.js';
import { catalog } from '../../public/cards/catalog.js';
import { cardViewImage } from '../../public/cards/card-view.js';
import { validateManifest } from './sync-card-assets.mjs';

const root = new URL('../../', import.meta.url);
const manifest = validateManifest(JSON.parse(await readFile(new URL('deployment/card-assets.json', root))));
const runtime = JSON.parse(await readFile(new URL('src/card-assets-manifest.json', root)));
const expanded = Object.fromEntries(Object.entries(runtime)
  .map(([path, asset]) => [path, {...asset, key:cardStorageKey(asset)}]));
if (!isDeepStrictEqual(expanded, manifest.assets)) throw new Error('Runtime and upload manifests differ');
const restored = new Set(manifest.restored);
const replacements = new Set(manifest.replacements?.filter(path => !path.startsWith('/assets/cards/classic/')));
for (const card of catalog) {
  for (const value of [card.image, card.downloadImage, card.foilImage, card.foilDownloadImage].filter(Boolean)) {
    const path = new URL(value, 'https://dragonballocg.com').pathname;
    if (!Object.hasOwn(manifest.assets, path)) throw new Error(`Missing release image: ${card.id} ${path}`);
    if (replacements.delete(path) && value !== path + '?v=' + manifest.assets[path].sha256.slice(0,12)) {
      throw new Error('Incorrect image version for replacement: ' + path);
    }
  }
  for (const [url, folder] of [[card.image, ''], [card.downloadImage, 'downloads/']]) {
    const path = '/assets/cards/restored/' + folder + card.id + '.webp';
    const hasScore = restored.delete(path);
    const template = '/assets/cards/restored/' + folder + 'original-template-' + card.id + '.webp';
    const converted = restored.delete(template);
    if (converted && !hasScore) throw new Error('Missing Score fallback for ' + card.id);
    const expected = converted ? template : hasScore ? path : url;
    if (converted && (cardViewImage(path, 'classic', 'https://dragonballocg.com') !== template ||
        cardViewImage(template, 'v3', 'https://dragonballocg.com') !== url)) {
      throw new Error('Original Template edition switching failed for ' + card.id);
    }
    if (cardViewImage(url, 'classic', 'https://dragonballocg.com') !== expected) {
      throw new Error('Restored Score viewer and release disagree: ' + path);
    }
  }
}
if (restored.size) throw new Error('Unrecognized Restored Score release paths');
if (replacements.size) throw new Error('Unrecognized card replacement paths');
const config = JSON.parse(await readFile(new URL('wrangler.jsonc', root)));
if (!config.assets.run_worker_first.includes('/assets/cards/*') ||
    !config.r2_buckets.some(b => b.binding === 'CARD_ASSETS' && b.bucket_name === 'dragonball-card-assets')) {
  throw new Error('Card storage route or binding is missing');
}
console.log(`Release verified: ${catalog.length} cards, ${Object.keys(manifest.assets).length} original image files, source ${manifest.sourceCommit}.`);
