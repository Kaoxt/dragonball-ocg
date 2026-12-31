"""Reconstruct the audited catalog and its readers before the Frieza #023 relabel."""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
REVISIONS = json.loads((ROOT / 'tests/helpers/frieza-023-revisions.json').read_bytes())


def before_event(root, path):
    data = (root / path).read_bytes()
    revision = REVISIONS.get(path)
    if revision:
        if hashlib.sha256(data).hexdigest() != revision['after_sha256']:
            raise ValueError('Unexpected revision of ' + path)
        for edit in revision['edits']:
            after = edit['after'].encode()
            if data.count(after) != 1:
                raise ValueError('Ambiguous historical edit in ' + path)
            data = data.replace(after, edit['before'].encode())
        if hashlib.sha256(data).hexdigest() != revision['before_sha256']:
            raise ValueError('Incorrect historical bytes for ' + path)
    return data
