import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {plan} from '../tools/deployment/verify-live.mjs';

const paths = (id, folder = '', prefix = '') => ['', 'downloads/'].map(size =>
  '/assets/cards/' + folder + size + prefix + id + '.webp');
const asset = value => ({sha256:createHash('sha256').update(value).digest('hex')});

async function liveChecks(t, ids, before, after) {
  const root = await mkdtemp(join(tmpdir(), 'live-card-images-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const git = (...args) => execFileSync('git', args, {cwd:root, encoding:'utf8'}).trim();
  const write = (path, value) => writeFile(join(root, path), value);
  const sourceCommit = 'a'.repeat(40);
  const catalog = ids.map(id => {
    const [image, downloadImage] = paths(id).map(path => path + '?v=regular');
    const [foilImage, foilDownloadImage] = paths(id, '', 'foil/').map(path => path + '?v=foil');
    return {id, image, downloadImage, foilImage, foilDownloadImage};
  });
  for (const dir of ['public/cards', 'src', 'deployment']) await mkdir(join(root, dir), {recursive:true});
  await write('package.json', '{"type":"module"}');
  await write('public/release-version.json', JSON.stringify({schema:1, source:'b'.repeat(40), cardSource:sourceCommit}));
  await write('public/cards/catalog.js', 'export const catalog = ' + JSON.stringify(catalog));
  await write('public/cards/card-links.js', 'export const cardPath = card => "/cards/" + card.id');
  await write('public/cards/index.html', '<title>Cards</title>');
  await write('src/card-pages.js', 'export const cardPage = request => new Response(request.url)');
  await write('deployment/card-assets.json', JSON.stringify({sourceCommit, assets:before}));
  git('init', '--quiet');
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'Verified baseline');
  await write('deployment/card-assets.json', JSON.stringify({sourceCommit, assets:after}));
  const {checks} = await plan(root, git('rev-parse', 'HEAD'));
  return new Map(checks.map(check => [check.url, check]));
}

test('live checks cover both sizes and the page for each of 100 changed cards only', async t => {
  const ids = Array.from({length:101}, (_, i) => 'card-' + i);
  const before = {}, after = {}, expected = new Set();
  for (const [i, id] of ids.entries()) {
    const [folder, prefix, query] = [
      ['', '', '?v=regular'], ['', 'foil/', '?v=foil'], ['classic/', '', ''],
      ['restored/', '', ''], ['restored/', 'original-template-', ''],
    ][i % 5];
    for (const [side, path] of paths(id, folder, prefix).entries()) {
      before[path] = after[path] = asset(path);
      if (i === 100) continue;
      if (side === i % 2) after[path] = asset('new ' + path);
      expected.add(path + query);
    }
  }
  const checks = await liveChecks(t, ids, before, after);
  assert.deepEqual(new Set([...checks.keys()].filter(url => url.startsWith('/assets/cards/'))), expected);
  for (const url of expected) assert.equal(checks.get(url).sha256, after[url.split('?')[0]].sha256);
  for (const [i, id] of ids.entries()) assert.equal(checks.has('/cards/' + id), i < 100);
});

test('reverting a conversion checks retired URLs, both fallback sizes and the page', async t => {
  const before = {}, after = {};
  const retired = [...paths('a', 'restored/', 'original-template-'), ...paths('b', 'restored/')];
  for (const path of retired) before[path] = asset(path);
  for (const path of [...paths('a', 'restored/'), ...paths('b')]) before[path] = after[path] = asset(path);
  const checks = await liveChecks(t, ['a', 'b'], before, after);
  for (const url of retired) assert.equal(checks.get(url).removed, true);
  for (const path of paths('a', 'restored/')) assert.equal(checks.get(path).sha256, after[path].sha256);
  for (const path of paths('b')) assert.equal(checks.get(path + '?v=regular').sha256, after[path].sha256);
  assert.ok(checks.has('/cards/a') && checks.has('/cards/b'));
});
