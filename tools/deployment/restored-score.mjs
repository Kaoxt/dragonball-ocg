import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { addReplacements, readReplacements } from './card-replacements.mjs';

export const templatePath = 'tools/deployment/original-template.json';
export const registryPath = 'tools/deployment/restored-score.json';
export const archivePath = 'tools/deployment/archived-cards.json';
const prefix = '/assets/cards/restored/';

// The registry supplies only card IDs and digests. Storage keys and both public
// paths are derived here so it cannot redirect unrelated catalog entries.
export function restoredAssets(registry) {
  const assets = {};
  if (registry?.schema !== 1 || !Array.isArray(registry.cards) || Object.keys(registry).length !== 2) {
    throw new Error('Invalid Restored Score registry');
  }
  const sizes = new Map();
  for (const card of registry.cards) {
    if (typeof card?.id !== 'string' || !/^[a-zA-Z0-9_-]{1,200}$/.test(card.id) || Object.keys(card).length !== 3) {
      throw new Error('Invalid Restored Score card');
    }
    for (const [field, folder] of [['display', ''], ['download', 'downloads/']]) {
      const path = prefix + folder + card.id + '.webp';
      const { sha256, size } = card[field] ?? {};
      if (Object.hasOwn(assets, path)) throw new Error('Duplicate Restored Score card: ' + card.id);
      if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256) || !Number.isSafeInteger(size) ||
          size <= 0 || size > 25 * 1024 * 1024 || Object.keys(card[field]).length !== 2 ||
          (sizes.has(sha256) && sizes.get(sha256) !== size)) throw new Error('Invalid Restored Score image: ' + path);
      sizes.set(sha256, size);
      assets[path] = { sha256, size, key: 'sha256/' + sha256 + '.webp' };
    }
  }
  return assets;
}

export function readRestored(root, records) {
  const templateRecord = records.find(r => r.path === templatePath);
  const record = records.find(r => r.path === registryPath);
  if (templateRecord && !record) throw new Error('Missing Score fallback registry');
  if (!record) {
    if (records.some(r => r.path.startsWith('public' + prefix))) throw new Error('Missing Restored Score registry');
    return null;
  }
  if (record.mode !== '100644' || record.type !== 'blob') throw new Error('Invalid Restored Score registry file');
  // Read this exact source revision, including during recovery from an older deployment.
  const data = JSON.parse(execFileSync('git', ['cat-file', 'blob', record.oid], { cwd: root, maxBuffer: 4 * 1024 * 1024 }));
  const assets = restoredAssets(data);
  if (!data.cards.length) throw new Error('Empty Restored Score registry');
  if (!templateRecord) return { cards: data.cards, assets };
  if (templateRecord.mode !== '100644' || templateRecord.type !== 'blob') throw new Error('Invalid Original Template registry file');
  const templates = JSON.parse(execFileSync('git', ['cat-file', 'blob', templateRecord.oid], { cwd: root, maxBuffer: 4 * 1024 * 1024 }));
  restoredAssets(templates);
  const baseline = new Set(data.cards.map(card => card.id));
  const templateIds = templates.cards.map(card => card.id);
  for (const id of templateIds) {
    if (!baseline.has(id) || baseline.has('original-template-' + id)) throw new Error('Invalid Original Template fallback or alias: ' + id);
  }
  // Use a distinct verified pair. Preserve the archived and live originals at their existing paths.
  const converted = templates.cards.map(card => ({ ...card, id: 'original-template-' + card.id }));
  const combined = restoredAssets({ schema: 1, cards: [...data.cards, ...converted] });
  return { cards: data.cards, assets: combined, templateIds };
}

export function addRestored(manifest, registry) {
  if (!registry) return manifest;
  for (const [path, asset] of Object.entries(manifest.assets)) {
    if (path.startsWith(prefix) && !isDeepStrictEqual(asset, registry.assets[path])) {
      throw new Error('Restored Score registry differs from audited Git image: ' + path);
    }
  }
  return { ...manifest, restored: Object.keys(registry.assets), assets: { ...manifest.assets, ...registry.assets } };
}

// Read regular, classic and foil references from the exact Git object that the
// workflow audited. Materialized local files must never enter a release.
export function readArchived(root, records) {
  const record = records.find(r => r.path === archivePath);
  if (!record) return null;
  if (record.type !== 'blob' || record.mode !== '100644' ||
      records.some(r => r.path.startsWith('public/assets/cards/'))) {
    throw new Error('Expected a regular card archive registry and no tracked card exports');
  }
  const value = JSON.parse(execFileSync('git', ['cat-file', 'blob', record.oid],
    {cwd:root, maxBuffer:8 * 1024 * 1024}));
  if (value?.schema !== 1 || Object.keys(value).length !== 2 ||
      !value.assets || Array.isArray(value.assets) || typeof value.assets !== 'object' ||
      !Object.keys(value.assets).length || Object.keys(value.assets).some(path => path.startsWith(prefix))) {
    throw new Error('Invalid archived card registry');
  }
  return value.assets;
}

// Cache the original archive. Both independent overlays must exactly match
// their committed registries when reconstructing the production inventory.
export function gitManifest(root, records, manifest) {
  const registry = readRestored(root, records);
  const archived = readArchived(root, records);
  if (archived) {
    const { restored, replacements, replacementLandscape, ...base } = manifest;
    base.assets = archived;
    const overlay = readReplacements(root, records, archived);
    if (!registry || !isDeepStrictEqual(manifest, addRestored(addReplacements(base,overlay), registry))) {
      throw new Error('Release differs from the committed card registries');
    }
    return base;
  }
  if (manifest.replacements || manifest.replacementLandscape) throw new Error('Replacement images need the card archive');
  if (!registry && !manifest.restored) return manifest;
  const paths = new Set(records.filter(r => r.path.startsWith('public/assets/cards/')).map(r => r.path.slice(6)));
  const { restored, ...base } = manifest;
  base.assets = Object.fromEntries(Object.entries(manifest.assets).filter(([path]) => paths.has(path)));
  if (!isDeepStrictEqual(manifest, addRestored(base, registry))) throw new Error('Release differs from the Restored Score registry');
  return base;
}
