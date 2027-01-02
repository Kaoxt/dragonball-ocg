import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {currentBatch, imagePlan, prepareImages} from '../tools/deployment/card-image-release.mjs';
import {replacementPath} from '../tools/deployment/card-replacements.mjs';
import {packageRelease} from '../tools/deployment/package-release.mjs';
import {archivePath, registryPath, templatePath} from '../tools/deployment/restored-score.mjs';
import {recoverProductionAudit} from '../tools/deployment/site-release.mjs';

const hash = text => createHash('sha256').update(text).digest('hex');
const file = text => ({sha256:hash(text), size:100});
const pair = id => ({id, display:file('display '+id), download:file('HD '+id)});
const registry = cards => JSON.stringify({schema:1,cards});
const git = (cwd,...args) => execFileSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
function commit(cwd) {
  git(cwd,'add','.');
  git(cwd,'-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','Fixture');
  return git(cwd,'rev-parse','HEAD');
}

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(),'image-release-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const root = join(dir,'source'), production = join(dir,'production'), output = join(dir,'generated');
  const write = async (path,value) => {
    await mkdir(dirname(join(root,path)),{recursive:true});
    await writeFile(join(root,path),value);
  };
  const cards = Array.from({length:101},(_,i)=>pair('card-'+i));
  const archived = {};
  const catalog = cards.map(({id},i)=>{
    const urls = ['','downloads/'].map(folder=>{
      const path = '/assets/cards/'+folder+id+'.webp';
      const asset = file(path);
      archived[path] = {...asset,key:'sha256/'+asset.sha256+'.webp'};
      return path+'?v='+asset.sha256.slice(0,12);
    });
    return {id, name:'Printed '+i, number:String(i), image:urls[0],downloadImage:urls[1]};
  });
  await write('public/cards/catalog.js','export const catalog = '+JSON.stringify(catalog)+';');
  await write('public/cards/card-view.js','const extraRestorations=new Set([]);const originalTemplates=new Set([]);');
  await write('public/game.js','// verified game');
  for (const path of ['tools/deployment/sync-card-assets.mjs','tools/deployment/verify-release.mjs',
    'tests/card-assets.test.js','tests/deployment-assets.test.mjs','tests/game.test.js','tests/deck-code.test.js',
    'tests/card-pages.test.js','src/card-assets.js']) await write(path,'// verified');
  await write('package.json','{}');
  await write('package-lock.json','{}');
  await write('wrangler.jsonc',JSON.stringify({assets:{run_worker_first:[]},r2_buckets:[]}));
  await write(archivePath,JSON.stringify({schema:1,assets:archived}));
  await write(registryPath,registry(cards));
  await write(templatePath,registry([]));
  await write(replacementPath,registry([]));
  git(root,'init','-q');
  const original = commit(root);
  await packageRelease(root,production,original,{requireArchive:true});
  git(production,'init','-q');
  const base = commit(production);
  const read = async path => JSON.parse(await readFile(join(production,path)));
  const marker = await read('public/release-version.json');
  const manifest = await read('deployment/card-assets.json');
  const updated = cards.slice(0,100).map(({id})=>({...pair(id+'-new'),id}));
  return {root, production, output, original, base, write, read, marker, manifest, updated,
    async add(path,value) { await write(path,value); return commit(root); },
    plan(before,source) { return imagePlan(root,before,source,marker,manifest); }};
}

test('100 template conversions can ship on the verified site while a gameplay change waits',async t=>{
  const f = await fixture(t);
  const before = await f.add('public/game.js','// pending game');
  const source = await f.add(templatePath,registry(f.updated));
  const args = [f.root,f.production,before,source,f.base,f.output];
  assert.equal(await prepareImages(...args,async()=>false),null,'no release while the live marker differs');
  assert.deepEqual(await prepareImages(...args,async live=>live.source===f.original),{cards:100,pairs:100});
  assert.deepEqual(git(f.production,'diff','--name-only').split('\n'),[
    'deployment/card-assets.json','public/cards/card-view.js','public/release-version.json','src/card-assets-manifest.json',
  ]);
  const marker = await f.read('public/release-version.json');
  assert.deepEqual(marker,{schema:1,source:f.original,cardSource:source,imageOnly:true});
  const manifest = await f.read('deployment/card-assets.json');
  assert.equal(Object.keys(manifest.assets).length,Object.keys(f.manifest.assets).length+200);
  for (const [path,asset] of Object.entries(f.manifest.assets)) assert.deepEqual(manifest.assets[path],asset);
  for (const card of f.updated) {
    for (const [side,folder] of [['display',''],['download','downloads/']]) {
      assert.equal(manifest.assets['/assets/cards/restored/'+folder+'original-template-'+card.id+'.webp'].sha256,card[side].sha256);
    }
  }
  const isolated = commit(f.production);
  git(f.root,'fetch','--quiet',f.production,isolated);
  assert.equal(await recoverProductionAudit(f.root,isolated,join(f.output,'audit.json')),false,
    'a live registry release never certifies the pending game on main');
  const next = await f.add(templatePath,registry([...f.updated,pair('card-100')]));
  assert.deepEqual(imagePlan(f.root,source,next,marker,manifest),{cards:1,pairs:1});
  assert.equal(f.plan(source,next),null,'a missing preceding batch cannot be silently included');
});

test('ordinary releases, mixed pushes, removals and changes to shared inputs stay together',async t=>{
  const f = await fixture(t);
  const warm = await f.add(templatePath,registry(f.updated));
  assert.equal(f.plan(f.original,warm),null);
  git(f.root,'switch','--detach',f.original);
  const pending = await f.add('public/game.js','// pending');
  const batch = await f.add(templatePath,registry(f.updated));
  assert.equal(f.plan(f.original,batch),null,'mixed push');
  const unrelated = await f.add('public/arena-lobby.js','// unrelated');
  assert.equal(currentBatch(f.root,batch,unrelated),true);
  const newer = await f.add(templatePath,registry([]));
  assert.equal(currentBatch(f.root,batch,newer),false);
  assert.equal(f.plan(unrelated,newer),null);
  for (const path of ['public/cards/catalog.js','public/cards/card-view.js','tools/card-templates/frame.svg',
    'tools/deployment/package-release.mjs','src/worker.js','package-lock.json','tools/deployment/source-archive.json']) {
    git(f.root,'switch','--detach',pending);
    const before = await f.add(path,'changed shared input');
    const source = await f.add(templatePath,registry(f.updated));
    assert.equal(f.plan(before,source),null,path);
    assert.equal(currentBatch(f.root,batch,source),false,path);
  }
});

test('a corrupt baseline or incomplete pair cannot reach production',async t=>{
  const f = await fixture(t);
  const before = await f.add('public/game.js','// pending');
  const bad = await f.add(templatePath,registry([{id:'card-0',display:file('missing HD')}]));
  await assert.rejects(prepareImages(f.root,f.production,before,bad,f.base,f.output,async()=>true),/Invalid Restored Score/);
  assert.equal(git(f.production,'status','--porcelain'),'');
  f.manifest.assets['/assets/cards/card-0.webp'].size++;
  assert.throws(()=>f.plan(before,bad),/differs/);
});
