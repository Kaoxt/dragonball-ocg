import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { replacementAssets, replacementPairs, replacementPath } from './card-replacements.mjs';
import { cloudflareStorage, verifyReplacementImage } from './sync-card-assets.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const key = pair => pair.id + ':' + pair.variant;

// Feed Pillow the exact bytes checked below. The mask is white only where the
// approved edit may change pixels. Compare all four channels independently.
const compare = `
from io import BytesIO
from PIL import Image, ImageChops
import sys
before, after, w, h, count = map(int, sys.argv[1:])
def decode(data, fmt, modes=None):
    image = Image.open(BytesIO(data), formats=[fmt])
    if image.size != (w,h) or getattr(image, 'n_frames', 1) != 1 or (modes and image.mode not in modes):
        raise ValueError('Unexpected image dimensions, frames or mask mode')
    image.load()
    return image
stream = sys.stdin.buffer
old = decode(stream.read(before), 'WEBP').convert('RGBA')
new = decode(stream.read(after), 'WEBP').convert('RGBA')
mask = decode(stream.read(), 'PNG', ('1','L')).convert('L')
if sum(mask.histogram()[1:255]) or mask.getextrema()[0] != 0:
    raise ValueError('Expected a binary mask with protected pixels')
r,g,b,a = ImageChops.difference(old,new).split()
delta = ImageChops.lighter(ImageChops.lighter(r,g),ImageChops.lighter(b,a))
if ImageChops.subtract(delta,mask).getbbox() or w*h-delta.histogram()[0] != count:
    raise ValueError('Changed pixels outside the approved mask or incorrect count')
`;

async function preflight({path, landscape, width, height, previous, next, file, proof}, directory) {
  const relative = path.slice('/assets/cards/'.length);
  const [before, after, mask] = await Promise.all([
    readFile(join(directory,'before',relative)), readFile(file),
    readFile(join(directory,'masks',relative.replace(/\.webp$/,'.png'))),
  ]);
  if (before.length !== previous.size || hash(before) !== previous.sha256 ||
      mask.length > 25 * 1024 * 1024 || hash(mask) !== proof.maskSha256) {
    throw new Error('Original or mask checksum mismatch: ' + path);
  }
  verifyReplacementImage(path,after,next,landscape);
  try {
    execFileSync(process.env.ARTWORK_PYTHON || 'python3',
      ['-I','-c',compare,...[before.length,after.length,width,height,proof.changedPixels].map(String)],
      {input:Buffer.concat([before,after,mask]), timeout:60000, stdio:['pipe','pipe','pipe']});
  } catch (error) {
    const reason = error.stderr?.toString().trim().split('\n').at(-1) || error.code || 'Pillow failed';
    throw new Error('Image review failed for ' + path + ': ' + reason);
  }
}

async function writeRegistry(path, before, cards) {
  const temp = path + '.tmp';
  const body = cards.map(card => '    ' + JSON.stringify(card)).join(',\n');
  await writeFile(temp, '{\n  "schema": 1,\n  "cards": [\n' + body + '\n  ]\n}\n', {flag:'wx'});
  try {
    if (await readFile(path,'utf8') !== before) throw new Error('Registry changed during upload. Retry to merge.');
    await rename(temp,path);
  } catch (error) {
    await unlink(temp);
    throw error;
  }
}

export async function registerReplacements({mode='--dry-run', proof, catalog, archived, registry, exportsDir, storage}) {
  if (!['--dry-run','--upload'].includes(mode)) throw new Error('Unknown replacement mode');
  if (proof?.schema !== 1 || !Array.isArray(proof.cards) || !proof.cards.length) throw new Error('Missing approved card proofs');
  const before = await readFile(registry,'utf8');
  const current = JSON.parse(before);
  replacementAssets(current,catalog,archived);
  const entries = new Map(current.cards.map(item => [key(item),item]));
  const resolvePair = replacementPairs(catalog,archived);
  const seen = new Set(), files = [];
  for (const item of proof.cards) {
    if (item?.approved !== true || seen.has(key(item))) throw new Error('Duplicate or unapproved card replacement');
    seen.add(key(item));
    const {id, variant} = item;
    const entry = {id,variant,approved:true};
    let changed = 0;
    for (const target of resolvePair(id,variant)) {
      const {side,path,base,width,height} = target;
      const previous = entries.get(key(item))?.[side] ?? base;
      const review = item[side];
      if (review?.previous !== previous.sha256 || review.lossless !== true ||
          review.width !== width || review.height !== height || review.changedOutsideMask !== 0 ||
          !Number.isSafeInteger(review.changedPixels) || review.changedPixels < 0 || review.changedPixels > width*height ||
          (review.changedPixels === 0) !== (review.sha256 === previous.sha256)) {
        throw new Error('Missing, invalid or stale approval for ' + path);
      }
      changed += review.changedPixels;
      const next = entry[side] = {base:base.sha256, sha256:review.sha256, size:review.bytes};
      const file = join(exportsDir,'after',path.slice('/assets/cards/'.length));
      files.push({...target,previous,next,file,proof:review});
    }
    if (!changed) throw new Error('No changed pixels for ' + id);
    entries.set(key(item),entry);
  }
  const cards = [...entries.values()].sort((a,b) => key(a)<key(b) ? -1 : key(a)>key(b) ? 1 : 0);
  replacementAssets({schema:1,cards},catalog,archived);

  // Complete all checks before the first network call. Existing objects are
  // immutable. Verify every R2 read-back before changing the local registry.
  for (const file of files) await preflight(file,exportsDir);
  if (mode === '--dry-run') return;
  for (const {file,path,landscape,next} of files) {
    const objectKey = 'sha256/' + next.sha256 + '.webp';
    let bytes = await storage.get(objectKey);
    if (bytes === null) {
      const upload = await readFile(file);
      verifyReplacementImage(path,upload,next,landscape);
      await storage.put(objectKey,upload,'image/webp');
      bytes = await storage.get(objectKey);
    }
    verifyReplacementImage(path,bytes,next,landscape);
  }
  await writeRegistry(registry,before,cards);
}

async function main(args) {
  const mode = args[0]?.startsWith('--') ? args.shift() : '--dry-run';
  if (args.length !== 2 || !['--dry-run','--upload'].includes(mode))
    throw new Error('Usage: node tools/deployment/upload-replacements.mjs [--dry-run|--upload] proof.json exports-dir');
  const proof = JSON.parse(await readFile(args[0]));
  const {catalog} = await import('../../public/cards/catalog.js');
  const archived = JSON.parse(await readFile(new URL('./archived-cards.json',import.meta.url))).assets;
  const registry = fileURLToPath(new URL('../../' + replacementPath,import.meta.url));
  const storage = mode === '--upload' ? cloudflareStorage({
    accountId:process.env.CLOUDFLARE_ACCOUNT_ID || 'c258dd1982f4b993816f209b2b7b57b5',
    bucket:'dragonball-card-assets', token:process.env.CLOUDFLARE_API_TOKEN,
  }) : undefined;
  await registerReplacements({mode,proof,catalog,archived,registry,exportsDir:args[1],storage});
  console.log('Verified ' + proof.cards.length + ' replacement pairs. ' +
    (mode === '--dry-run' ? 'Dry run completed without writes.' : 'Review ' + replacementPath + ' before committing.'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
}
