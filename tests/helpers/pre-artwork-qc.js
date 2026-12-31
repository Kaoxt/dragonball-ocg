import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import event from './frieza-023-revisions.json' with {type:'json'};
import {revisionReader} from './read-card-revision.js';
import history from '../../tools/card-corrections/artwork-qc/integration-files.json' with {type:'json'};
// The sparse audit includes tests, but loads only card snapshots from tools.
import originalTemplate from './original-template-revisions.json' with {type:'json'};
import formats from './deck-format-revisions.json' with {type:'json'};
import avatars from './deck-avatar-revisions.json' with {type:'json'};

// Reverse just the approved text edits, without copying the entire catalog.
const root = fileURLToPath(new URL('../../',import.meta.url));
function beforeEvent(absolute) {
  const current = readFileSync(absolute);
  const name = path.relative(root,absolute);
  if (!Object.hasOwn(event,name)) return current;
  const revision = event[name];
  const digest = bytes => createHash('sha256').update(bytes).digest('hex');
  assert.equal(digest(current), revision.after_sha256, name);
  let previous = current.toString('utf8');
  for (const {after, before} of revision.edits) {
    assert.equal(previous.split(after).length, 2, name);
    previous = previous.replace(after, () => before);
  }
  assert.equal(digest(previous), revision.before_sha256, name);
  return Buffer.from(previous);
}

// Verify the current hash before exposing the original pre-QC snapshot.
export const beforeArtworkQC = revisionReader(history, revisionReader(avatars, revisionReader(formats, revisionReader(originalTemplate, beforeEvent))));
export function preQCCatalog() {
  const source = beforeArtworkQC('public/cards/catalog.js').toString();
  return JSON.parse(source.slice(source.indexOf('['), source.lastIndexOf(']') + 1));
}
