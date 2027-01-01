import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import scoreGuidance from './score-imprint-revisions.json' with {type:'json'};
import event from './frieza-023-revisions.json' with {type:'json'};
import {revisionReader} from './read-card-revision.js';
import history from '../../tools/card-corrections/artwork-qc/integration-files.json' with {type:'json'};
// The sparse audit includes tests, but loads only card snapshots from tools.
import originalTemplate from './original-template-revisions.json' with {type:'json'};
import crdFormats from './crd-format-revisions.json' with {type:'json'};
import expandedDecks from './expanded-deck-revisions.json' with {type:'json'};
import formats from './deck-format-revisions.json' with {type:'json'};
import avatars from './deck-avatar-revisions.json' with {type:'json'};

// Verify current instructions and the catalog before restoring their earlier text.
const textRevisions = {...event, ...scoreGuidance};
const root = fileURLToPath(new URL('../../',import.meta.url));
function beforeTextEdits(absolute) {
  const current = readFileSync(absolute);
  const name = path.relative(root,absolute);
  if (!Object.hasOwn(textRevisions,name)) return current;
  const revision = textRevisions[name];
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
const beforeFormatRules = revisionReader(crdFormats, beforeTextEdits);
export const beforeArtworkQC = revisionReader(history, revisionReader(avatars, revisionReader(formats, revisionReader(originalTemplate, revisionReader(expandedDecks, beforeFormatRules)))));
export function preQCCatalog() {
  const source = beforeArtworkQC('public/cards/catalog.js').toString();
  return JSON.parse(source.slice(source.indexOf('['), source.lastIndexOf(']') + 1));
}
