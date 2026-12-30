import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addReplacements, applyReplacements, replacementAssets } from '../tools/deployment/card-replacements.mjs';
import { registerReplacements } from '../tools/deployment/upload-replacements.mjs';
import { syncAssets, validateManifest, verifyReplacementImage } from '../tools/deployment/sync-card-assets.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const asset = bytes => ({sha256:hash(bytes), size:bytes.length, key:'sha256/' + hash(bytes) + '.webp'});
const manifest = assets => ({schema:1, repository:'Kaoxt/dragonball-ocg', sourceCommit:'a'.repeat(40), assets});
const registry = (...cards) => ({schema:1, cards});
const id = '1-aa-printer';
const display = '/assets/cards/name_v2.webp', download = '/assets/cards/downloads/name_v2.webp';
const foil = '/assets/cards/foil/different.webp', fullFoil = '/assets/cards/downloads/foil/different.webp';
const classic = '/assets/cards/classic/' + id + '.webp', fullClassic = '/assets/cards/classic/downloads/' + id + '.webp';
const version = (base, path) => path + '?v=' + base[path].sha256.slice(0,12);

function fixture() {
  const archived = {};
  const side = path => {
    const {sha256,size} = asset(path + ' updated');
    archived[path] = asset(path);
    return {base:archived[path].sha256, sha256, size};
  };
  const card = (variant,front,full) => ({id,variant,approved:true,display:side(front),download:side(full)});
  const regular = card('regular',display,download), shiny = card('foil',foil,fullFoil), old = card('classic',classic,fullClassic);
  const catalog = [{id, image:version(archived,display), downloadImage:version(archived,download),
    foilImage:version(archived,foil), foilDownloadImage:version(archived,fullFoil)}];
  return {catalog, archived, regular, shiny, old};
}

test('regular, classic and foil overlays use the approved physical pairs and version only their catalog fields', () => {
  const {catalog,archived,regular,shiny,old} = fixture();
  const baseline = structuredClone(archived);
  assert.equal(replacementAssets(registry(),catalog,archived),null);
  const overlay = replacementAssets(registry(regular,shiny,old),catalog,archived);
  const release = validateManifest(addReplacements(manifest(archived),overlay));
  assert.deepEqual(release.replacements,[display,download,foil,fullFoil,classic,fullClassic]);
  for (const path of release.replacements) assert.deepEqual(release.assets[path],asset(path + ' updated'));
  assert.deepEqual(archived,baseline);
  assert.deepEqual(applyReplacements(structuredClone(catalog),overlay),[{id,
    image:version(release.assets,display),downloadImage:version(release.assets,download),
    foilImage:version(release.assets,foil),foilDownloadImage:version(release.assets,fullFoil)}]);
  const wide = replacementAssets(registry(regular),[{...catalog[0],width:1484,height:1060}],archived);
  assert.deepEqual(validateManifest(addReplacements(manifest(archived),wide)).replacementLandscape,[display,download]);
  assert.throws(() => applyReplacements([],overlay),/catalog changed/);
  assert.throws(() => addReplacements(manifest({}),overlay),/Missing archive/);
  for (const patch of [{replacements:[display]}, {replacements:[display,display,download]},
    {replacementLandscape:null}, {replacementLandscape:[display]}, {replacementLandscape:[classic,fullClassic]}, {replacementLandscape:['missing']}]) {
    assert.throws(() => validateManifest({...release,...patch}),/replacement image/);
  }
});

test('unapproved, unsupported, ambiguous, incomplete and stale registry mappings fail closed', () => {
  const {catalog,archived,regular,shiny,old} = fixture();
  const card = catalog[0];
  for (const patch of [{approved:false}, {approved:1}, {id:'../x'}, {id:'unknown'}, {variant:'restored'},
    {download:null}, {display:{...regular.display,base:hash('older')}}, {display:{...regular.display,size:0}},
    {display:{...regular.display,path:foil}}, {path:foil}]) {
    assert.throws(() => replacementAssets(registry({...regular,...patch}),catalog,archived), /replacement/);
  }
  assert.throws(() => replacementAssets(registry(regular,regular),catalog,archived),/duplicate/);
  assert.throws(() => replacementAssets(registry(regular),[card,{...card,id:'other'}],archived),/Ambiguous/);
  assert.throws(() => replacementAssets(registry(regular),[{...card,image:display}],archived),/archived/);
  assert.throws(() => replacementAssets(registry(shiny),[{...card,foilImage:null}],archived),/archived/);
  assert.throws(() => replacementAssets(registry(old),catalog,{...archived,[fullClassic]:null}),/archived/);
  const other = '/assets/cards/downloads/wrong.webp';
  archived[other] = asset(other);
  assert.throws(() => replacementAssets(registry(regular),[{...card,downloadImage:version(archived,other)}],archived),/Mismatched/);
});

// Use real decoded WebPs with one red-channel change at each native resolution.
// A difference check looking only at alpha would incorrectly accept the bad mask.
async function exportsFixture(t) {
  const exportsDir = await mkdtemp(join(tmpdir(),'replacement-test-'));
  t.after(() => rm(exportsDir,{recursive:true,force:true}));
  execFileSync(process.env.ARTWORK_PYTHON || 'python3',['-I','-c',`
from PIL import Image
from pathlib import Path
for stage in ('before','after','masks'):
    Path(stage,'downloads').mkdir(parents=True)
for folder,scale in [('',1), ('downloads',2)]:
    card = Image.new('RGB',(1060*scale,1484*scale),'white')
    card.save(Path('before',folder,'name_v2.webp'),lossless=True,method=0)
    card.putpixel((10,20),(0,255,255))
    card.save(Path('after',folder,'name_v2.webp'),lossless=True,method=0)
    mask = Image.new('L',card.size,0)
    mask.putpixel((10,20),255)
    mask.save(Path('masks',folder,'name_v2.png'))
    mask.putpixel((10,20),0)
    mask.putpixel((100,200),255)
    mask.save(Path('masks',folder,'wrong.png'))
`],{cwd:exportsDir});
  const archived = {}, originals = new Map(), replacements = new Map();
  const entry = {id,variant:'regular',approved:true};
  for (const [path,side,scale] of [[display,'display',1],[download,'download',2]]) {
    const file = path.slice('/assets/cards/'.length);
    const [before,after,mask] = await Promise.all([readFile(join(exportsDir,'before',file)), readFile(join(exportsDir,'after',file)),
      readFile(join(exportsDir,'masks',file.replace('.webp','.png')))]);
    archived[path] = asset(before);
    originals.set(asset(before).key,before);
    replacements.set(asset(after).key,after);
    entry[side] = {previous:hash(before),sha256:hash(after),bytes:after.length,lossless:true,width:1060*scale,height:1484*scale,
      maskSha256:hash(mask),changedPixels:1,changedOutsideMask:0};
  }
  const catalog = [{id,image:version(archived,display),downloadImage:version(archived,download)}];
  const path = join(exportsDir,'registry.json');
  await writeFile(path,JSON.stringify(registry()));
  return {options:{exportsDir,proof:registry(entry),registry:path,archived,catalog},originals,replacements};
}

test('dry runs never write; uploads preflight both proofs and check every immutable object before registration', async t => {
  const {options,replacements} = await exportsFixture(t);
  const read = async () => JSON.parse(await readFile(options.registry));
  await registerReplacements(options);
  assert.deepEqual(await read(),registry());
  const entry = options.proof.cards[0];
  const calls = [], storage = {get:async key => {calls.push(key); return null;},put:async () => assert.fail('Unexpected upload')};
  const upload = patch => registerReplacements({...options,storage,mode:'--upload',proof:registry({...entry,...patch})});
  for (const patch of [{approved:false}, {download:null}, {display:{...entry.display,changedOutsideMask:1}},
    {download:{...entry.download,changedPixels:0}}, {download:{...entry.download,previous:hash('unknown')}}]) {
    await assert.rejects(upload(patch),/unapproved|approval/);
  }
  await assert.rejects(upload({download:{...entry.download,changedPixels:2}}),/incorrect count/);
  const mask = join(options.exportsDir,'masks/downloads/name_v2.png');
  const good = await readFile(mask), bad = await readFile(join(options.exportsDir,'masks/downloads/wrong.png'));
  await writeFile(mask,bad);
  await assert.rejects(upload({}),/checksum/);
  await assert.rejects(upload({download:{...entry.download,maskSha256:hash(bad)}}),/outside the approved mask/);
  await writeFile(mask,good);
  assert.deepEqual(calls,[]);
  const [front,full] = [...replacements.keys()];
  const objects = new Map([[front,replacements.get(front)]]);
  storage.get = async key => {calls.push(key);return objects.get(key) ?? null;};
  storage.put = async (key,bytes,type) => {
    assert.equal(key,full);
    assert.equal(type,'image/webp');
    assert.deepEqual(bytes,replacements.get(full));
    objects.set(key,Buffer.from('corrupt'));
  };
  await assert.rejects(upload({}),/checksum/);
  assert.deepEqual(calls,[front,full,full]);
  assert.deepEqual(await read(),registry());
  objects.delete(full);
  storage.put = async (key,bytes) => objects.set(key,bytes);
  await upload({});
  const submitted = await read();
  assert.deepEqual(submitted.cards[0].download,{base:entry.download.previous,sha256:entry.download.sha256,size:entry.download.bytes});
  assert.equal(replacementAssets(submitted,options.catalog,options.archived).assets[display].key,front);
  await assert.rejects(upload({}),/stale/);
});

test('R2 checks only changed paths on forward and rollback releases, even for aliases and partial retries', async t => {
  const {options,originals,replacements} = await exportsFixture(t);
  const [front,full] = [...replacements.keys()];
  const unrelated = Buffer.from('unrelated');
  const objects = new Map([...originals,...replacements,[asset(unrelated).key,unrelated]]);
  const base = manifest({...options.archived, '/assets/cards/another.webp':asset(unrelated),
    '/assets/cards/alias.webp':asset(objects.get(front))});
  const next = {...base,sourceCommit:'b'.repeat(40),replacements:[display,download],
    assets:{...base.assets,[display]:asset(objects.get(front)),[download]:asset(objects.get(full))}};
  const reads = [];
  const storage = {
    get:async key => {if (key.startsWith('sha256/')) reads.push(key); return objects.get(key) ?? null;},
    put:async (key,bytes) => {assert.ok(key.startsWith('_'));objects.set(key,bytes);},
  };
  const sync = release => {reads.length=0;return syncAssets(release,storage,{log:()=>{}});};
  await sync(base);
  objects.delete(full);
  await assert.rejects(sync(next),/Missing replacement/);
  assert.equal(objects.has('_releases/'+next.sourceCommit+'.json'),false);
  assert.deepEqual(new Set(reads),new Set([front,full]));
  objects.set(full,replacements.get(full));
  await sync(next);
  assert.deepEqual(reads,[full]);
  await sync(next);
  assert.deepEqual(reads,[]);
  await sync(base);
  assert.deepEqual(new Set(reads),new Set(originals.keys()));
  await sync(next);
  assert.deepEqual(new Set(reads),new Set([front,full]));
  await assert.rejects(sync({...next,replacementLandscape:[display,download]}),/lossless 1484x1060|lossless 2968x2120/);
  assert.throws(() => verifyReplacementImage(display,objects.get(full),asset(objects.get(full))),/lossless 1060x1484/);
  assert.throws(() => verifyReplacementImage(download,objects.get(front),asset(objects.get(front))),/lossless 2120x2968/);
});
