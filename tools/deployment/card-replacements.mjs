import { execFileSync } from 'node:child_process';
import { replacementShape } from './sync-card-assets.mjs';

export const replacementPath = 'tools/deployment/card-replacements.json';
const variants = new Map([
  ['regular', ['image', 'downloadImage']],
  ['foil', ['foilImage', 'foilDownloadImage']],
  ['classic', []],
]);
const exact = (value, fields) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === fields.length && fields.every(name => Object.hasOwn(value, name));
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const size = bytes => Number.isSafeInteger(bytes) && bytes > 0 && bytes <= 25 * 1024 * 1024;

// The approved ID selects a catalog printing, never a caller-supplied path.
// Some versions use a filename suffix and many cards have no printed foil.
export function replacementPairs(catalog, archived) {
  const byId = new Map();
  const paths = new Set();
  for (const card of catalog) {
    if (byId.has(card.id)) throw new Error('Ambiguous catalog card: ' + card.id);
    byId.set(card.id, card);
    for (const field of ['image','downloadImage','foilImage','foilDownloadImage']) {
      if (!card[field]) continue;
      const path = card[field].split('?')[0];
      if (paths.has(path)) throw new Error('Ambiguous catalog image: ' + path);
      paths.add(path);
    }
  }
  return (id, variant) => {
    const card = byId.get(id), fields = variants.get(variant);
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,200}$/.test(id) || !card || !fields) {
      throw new Error('Unknown replacement card or variant: ' + id);
    }
    const landscape = variant !== 'classic' && card.width > card.height;
    const pair = ['display','download'].map((side, index) => {
      const field = fields[index], folder = index ? 'downloads/' : '';
      const url = field ? card[field] : '/assets/cards/classic/' + folder + id + '.webp';
      const path = url?.split('?')[0];
      const base = archived?.[path];
      const shape = replacementShape(path, landscape);
      const prefix = '/assets/cards/' + (field ? '' : 'classic/') + folder + (variant === 'foil' ? 'foil/' : '');
      if (!shape || !path.startsWith(prefix) || path.slice(prefix.length).includes('/') ||
          !digest(base?.sha256) || !size(base.size) || base.key !== 'sha256/' + base.sha256 + '.webp' ||
          (field && url !== path + '?v=' + base.sha256.slice(0,12))) {
        throw new Error('No matching archived ' + variant + ' ' + side + ' for ' + id);
      }
      return { side, field, url, path, base, landscape, ...shape };
    });
    if (pair[0].companion !== pair[1].path) throw new Error('Mismatched replacement pair: ' + id);
    return pair;
  };
}

export function replacementAssets(data, catalog, archived) {
  if (!exact(data, ['schema','cards']) || data.schema !== 1 || !Array.isArray(data.cards)) {
    throw new Error('Invalid card replacement registry');
  }
  if (!data.cards.length) return null;
  const pair = replacementPairs(catalog, archived);
  const assets = {}, revisions = new Map(), landscape = [];
  for (const entry of data.cards) {
    if (!exact(entry, ['id','variant','approved','display','download']) || entry.approved !== true) {
      throw new Error('Expected an approved card replacement pair');
    }
    for (const target of pair(entry.id,entry.variant)) {
      const {side,field,path,url,base} = target;
      const next = entry[side];
      if (!exact(next, ['base','sha256','size']) || next.base !== base.sha256 ||
          !digest(next.sha256) || !size(next.size) || (next.sha256 === next.base && next.size !== base.size) ||
          Object.hasOwn(assets,path)) throw new Error('Invalid, duplicate or stale replacement: ' + path);
      assets[path] = {sha256:next.sha256, size:next.size, key:'sha256/' + next.sha256 + '.webp'};
      if (target.landscape) landscape.push(path);
      if (field) {
        if (!revisions.has(entry.id)) revisions.set(entry.id, []);
        revisions.get(entry.id).push({field, url, next:path + '?v=' + next.sha256.slice(0,12)});
      }
    }
  }
  return {assets,revisions,landscape};
}

export function readReplacements(root, records, archived) {
  if (!records.some(r => r.path === replacementPath)) return null; // earlier releases
  function blob(path) {
    const record = records.find(r => r.path === path);
    if (record?.type !== 'blob' || record.mode !== '100644') throw new Error('Invalid replacement input: ' + path);
    return execFileSync('git', ['cat-file','blob',record.oid], {cwd:root, encoding:'utf8', maxBuffer:32 * 1024 * 1024});
  }
  const data = JSON.parse(blob(replacementPath));
  if (!data?.cards?.length) return replacementAssets(data, [], archived);
  const prefix = 'export const catalog = ', source = blob('public/cards/catalog.js').trimEnd();
  if (!source.startsWith(prefix) || !source.endsWith(';')) throw new Error('Invalid replacement catalog');
  return replacementAssets(data, JSON.parse(source.slice(prefix.length,-1)), archived);
}

export function addReplacements(manifest, registry) {
  if (!registry) return manifest;
  const replacements = Object.keys(registry.assets);
  if (replacements.some(path => !Object.hasOwn(manifest.assets,path))) throw new Error('Missing archive image for replacement');
  return {...manifest, replacements, ...(registry.landscape.length ? {replacementLandscape:registry.landscape} : {}),
    assets:{...manifest.assets,...registry.assets}};
}

// Apply only version keys in the generated catalog. Source proofs and the
// original archive remain usable by the full artwork audit and rollback.
export function applyReplacements(cards, registry) {
  if (!registry) return cards;
  const byId = new Map(cards.map(card => [card.id, card]));
  for (const [id, changes] of registry.revisions) {
    const card = byId.get(id);
    for (const {field,url,next} of changes) {
      if (card?.[field] !== url) throw new Error('Replacement catalog changed for ' + id);
      card[field] = next;
    }
  }
  return cards;
}
