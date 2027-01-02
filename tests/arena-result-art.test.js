import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync, readFileSync} from 'node:fs';
import {catalog} from '../public/cards/catalog.js';
import {isPersonality} from '../public/cards/card-types.js';
import {portraitCharacter, portraitChoices} from '../public/arena-portraits.js';
import {resultArtFor} from '../public/arena-result-art.js';
import {resultSceneFor} from '../public/arena-result-scene.js';
import {lighting, mainCutouts} from '../public/arena-result-lighting.js';

const art = (id, avatarId) => resultArtFor({level:1, personalities:[{id}], avatarId});

test('every reachable form has its own painting and energy path', () => {
  const assets = new Set(['broly.webp', 'broly-tall.webp', 'aura.webp', 'fields/goku-wide.webp']);
  const forms = new Set(), paths = new Set(), paintings = new Set();
  for (const card of catalog.filter(isPersonality)) {
    for (const avatarId of [null, ...portraitChoices(card).map(c => c.id)]) {
      const scene = resultSceneFor({level:1, personalities:[{id:card.id}], avatarId});
      const id = scene.figureId;
      assert.ok(id, card.id);
      if (forms.has(id)) continue;
      forms.add(id);
      if (id === 'broly') {
        assert.ok(scene.painted);
      } else {
        for (const [type, folder] of [['figure','figures'], ['background','fields']]) {
          const file = folder+'/'+id+'.webp';
          assert.equal(scene[type], '/arena/results/'+file);
          assets.add(file);
        }
      }
      assert.match(scene.color, /^#[0-9a-f]{6}$/i);
      assert.match(scene.accent, /^#[0-9a-f]{6}$/i);
      assert.ok(scene.period > 0 && scene.motion && scene.particle, id);
      assert.equal(scene.track.length,12,id);
      assert.ok(scene.track.every(value => value > 0 && value < 100),id);
      const path = scene.track.join(',');
      assert.ok(!paths.has(path), 'Duplicate animation path for '+id);
      paths.add(path);
    }
  }
  assert.ok(forms.size >= 271);
  for (const file of assets) {
    const data = readFileSync(new URL('../public/arena/results/'+file, import.meta.url));
    assert.equal(data.toString('ascii',8,12), 'WEBP', file);
    assert.equal(data.readUInt32LE(4)+8, data.length, file);
    if (file.startsWith('figures/')) continue;
    const digest = createHash('sha256').update(data).digest('hex');
    assert.ok(!paintings.has(digest), 'Duplicate painting for '+file);
    paintings.add(digest);
  }
});

test('printing-specific designs work even when there is no dedicated deck avatar', () => {
  for (const [id,figure] of [
    ['fusion-125-vegito-super-saiyan', 'vegito-ssj'],
    ['shadow-dragon-268-vegeta-golden-oozaru', 'vegeta-ape-gt'],
    ['baby-pre6-vegeta-super-saiyan', 'vegeta-ssj-gt'],
    ['shadow-dragon-267-vegeta-the-rash-ss', 'vegeta-ssj-gt'],
    ['shadow-dragon-117-gohan-super-saiyan', 'gohan-ssj-gt'],
    ['super-17-078-goten-super-saiyan', 'goten-ssj-gt'],
    ['kid-buu-053-kid-trunks-teenager', 'kid-trunks-teen'],
    ['baby-ht2-baby-vegeta-the-maniacal', 'baby-vegeta-ape'],
    ['shadow-dragon-279-oceanus-shenron-of-the-ocean', 'oceanus-shenron-princess']
  ]) assert.equal(art(id).figureId, figure, id);
});

test('all printed personalities and deck choices resolve to existing HD art for the active identity', () => {
  const verified = new Set();
  for (const card of catalog.filter(isPersonality)) {
    const choices = portraitChoices(card).map(c => c.id);
    // A live player carries the ID and may have an outdated name, without
    // catalog metadata. Fill the preceding levels with a different identity.
    const personalities = Array.from({length:card.level-1}, () => ({id:'saiyan-158-goku'}));
    personalities.push({id:card.id, name:'Outdated title'});
    for (const avatarId of [null, ...choices]) {
      const result = resultArtFor({level:card.level, personalities, avatarId});
      assert.equal(result.character, portraitCharacter(card), card.id);
      assert.ok(choices.includes(result.id), card.id);
      assert.match(result.color, /^#[\da-f]{6}$/i);
      assert.match(result.accent, /^#[\da-f]{6}$/i);
      assert.equal(result.portrait, '/arena/portraits/hd/' + result.id + '.webp');
      if (!verified.has(result.portrait)) {
        assert.ok(existsSync(new URL('../public' + result.portrait, import.meta.url)), result.portrait);
        verified.add(result.portrait);
      }
    }
  }
  assert.ok(verified.size > 0);
});

test('a named transformation overrides the deck avatar without changing the player', () => {
  const player = {avatarId:'goku-kaioken', level:2, personalities:[
    {id:'saiyan-158-goku'}, {id:'majin-buu-157-goku-super-saiyan'},
    {id:'majin-buu-158-goku-super-saiyan-2'}, {id:'shadow-dragon-119-goku-the-ss4-battler'},
    {id:'majin-buu-152-goku-super-saiyan-3'}, {id:'shadow-dragon-238-goku-the-invincible-ss4'}
  ]};
  const original = structuredClone(player);
  assert.equal(resultArtFor(player).id, 'goku-ssj-z');
  assert.deepEqual(player, original);
  assert.deepEqual(player.personalities.map((c,i) => resultArtFor({...player,level:i+1}).id), [
    'goku-kaioken', 'goku-ssj-z', 'goku-ssj2-z', 'goku-ssj4-gt', 'goku-ssj3-z', 'goku-ssj4-gt'
  ]);
  assert.equal(art('baby-267-goku-super-saiyan').id, 'goku-ssj-gt');
  assert.equal(art('baby-268-goku-super-saiyan-3').id, 'goku-ssj3-gt');
  assert.equal(art('gt-atari-a2-goku-golden-oozaru').id, 'goku-ape-gt');
  assert.equal(art('baby-290-goku').id, 'goku-gt');
  assert.equal(art('saiyan-158-goku', 'vegeta').id, 'goku');
});

test('Broly uses the Z forms rather than matching the Movie 8 set title', () => {
  const movie = 'movie-8-broly-the-legendary-super-saiyan-';
  const promos = 'broly-movie-promos-';
  for (const [id,expected] of [
    [movie+'001-broly','broly-base'], [movie+'003-broly-super-saiyan','broly-ssj'],
    [movie+'004-broly-the-legendary-saiyan','broly'], [movie+'005-broly-the-unstoppable','broly'],
    [promos+'br1-broly-the-calm','broly-base'], [promos+'br2-broly-super-saiyan','broly-ssj'],
    [promos+'br3-broly-empowered','broly'], [promos+'b1-broly-the-gentle','broly-base'],
    [promos+'b3-broly-the-ferocious','broly'], [promos+'b4-broly-the-unbeatable','broly'],
    ['baby-m14-broly','broly-base'], ['baby-f1-broly','broly-ssj'], ['baby-m15-broly','broly']
  ]) assert.equal(art(id, expected === 'broly' ? 'broly-base' : 'broly').id, expected, id);
});

test('merged and mixed stacks follow the active card, including identities without three starter levels', () => {
  for (const [id,expected] of [
    ['fusion-123-vegito','vegito'], ['fusion-125-vegito-super-saiyan','vegito'],
    ['shadow-dragon-192-gogeta-super-saiyan-4','gogeta'],
    ['majin-buu-154-gotenks','gotenks-base'], ['majin-buu-155-gotenks-super-saiyan','gotenks'],
    ['fusion-124-gotenks-super-saiyan-3','gotenks-ssj3'],
    ['fusion-106-majin-buu-gotenks-absorbed','majin-buu-gotenks'],
    ['fusion-105-majin-buu-gohan-absorbed','majin-buu-gohan'],
    ['fusion-057-majin-buu-piccolo-absorbed','majin-buu-piccolo'],
    ['kid-buu-055-kid-buu-majin-buu','majin-buu-kid'],
    ['super-17-079-majuub-papayaman','uub-papayaman'],
    ['cell-188-cell-stage-one','cell-first'], ['cell-189-cell-stage-two','cell-second'],
    ['cell-190-cell-perfect','cell'], ['baby-246-baby-vegeta-golden-oozaru','baby-vegeta-ape'],
    ['trunks-163-frieza-the-cyborg','frieza-mecha'], ['cosmic-anthology-ca2-supreme-west-kai','supreme-west-kai']
  ]) assert.equal(art(id, 'goku').id, expected, id);
  const player = {level:2, avatarId:'kid-trunks', personalities:[
    {id:'kid-buu-053-kid-trunks-teenager'}, {id:'trunks-186-trunks-the-swordsman'}
  ]};
  assert.equal(resultArtFor(player).id, 'trunks');
});

test('custom data cannot choose assets or replace a missing active card with another identity', () => {
  const forged = {id:'unknown', type:'Main Personality', name:'Goku', image:'https://example.com/custom.webp'};
  for (const player of [undefined, {}, {level:1, personalities:[forged], avatarId:'goku'},
    {level:2, personalities:[{id:'saiyan-158-goku'}], avatarId:'goku'},
    {level:1, personalities:[{id:'saiyan-006-red-lunge-punch'}]}]) {
    assert.equal(resultArtFor(player).portrait, null);
    assert.equal(resultArtFor(player).id, null);
  }
  assert.deepEqual(art('saiyan-158-goku', '../../other'), art('saiyan-158-goku'));
  assert.deepEqual(art('saiyan-158-goku', 'https://example.com'), art('saiyan-158-goku'));
});

test('the MP display roster links each new painting to one resolved form and one light profile', () => {
  const forms = new Set();
  for (const card of catalog.filter(isPersonality)) {
    for (const id of [null, ...portraitChoices(card).map(c => c.id)]) {
      forms.add(art(card.id, id).figureId);
    }
  }
  const supported = new Set([...mainCutouts, ...lighting.keys()]);
  assert.equal(supported.size, mainCutouts.size + lighting.size);
  assert.ok(supported.size >= 232);
  for (const id of supported) assert.ok(forms.has(id), id);
  const files = new Set();
  assert.ok([...lighting.values()].filter(p => !p.screenOnly).length >= 68);
  const tracks = new Set();
  for (const [id, profile] of lighting) {
    assert.match(id, /^[a-z0-9-]+$/);
    assert.ok(profile.hot[0] >= 0 && profile.hot[0] <= 750, id);
    assert.ok(profile.hot[1] >= 0 && profile.hot[1] <= 1000, id);
    if (id !== 'goku') {
      assert.ok(profile.beat > 0 && profile.intensity > 0, id);
      assert.ok(profile.paths.length && profile.arcs.length, id);
      const track = JSON.stringify(profile.paths);
      assert.ok(!tracks.has(track), 'Repeated beam layout for '+id);
      tracks.add(track);
      for (const [x,y,X,Y,width,color] of profile.paths) {
        assert.ok([x,y,X,Y,width].every(Number.isFinite), id);
        assert.ok(width > 0 && Math.hypot(X-x,Y-y) > 0, id);
        assert.match(color, /^#[0-9a-f]{6}$/i);
      }
    }
    const file = new URL('../public/arena/results/hd/'+id+'.webp', import.meta.url);
    const data = readFileSync(file);
    assert.equal(data.toString('ascii',8,12), 'WEBP', id);
    assert.equal(data.readUInt32LE(4)+8, data.length, id);
    const hash = createHash('sha256').update(data).digest('hex');
    assert.ok(!files.has(hash), 'Repeated MP painting for '+id);
    files.add(hash);
  }
});
