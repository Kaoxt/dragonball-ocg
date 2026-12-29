"""Offline integration tests using a tiny local Git upload-pack server."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest import mock


sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("restore", ROOT / "tools/deployment/restore-archive.py")
restore = importlib.util.module_from_spec(spec)
spec.loader.exec_module(restore)

PUBLIC = "public/assets/cards/example.webp"
DUPLICATE = "tools/card-corrections/test/copy.webp"
SOURCE = "tools/card-templates/set 1/art.svg"
LOCAL = "tools/card-templates/set 1/same.png"


def record(data, kind):
    oid = hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()
    sha = hashlib.sha256(data).hexdigest()
    return dict(oid=oid, size=len(data), sha256=sha, key={
        "published": f"sha256/{sha}.webp", "archive": f"source-archive/sha256/{sha}", "kept": f"git/{oid}",
    }[kind])


class ArchiveTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(dir=ROOT)
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name) / "new"
        self.repo = Path(tmp.name) / "old"
        for d in [self.root, self.repo]:
            d.mkdir()
            restore.git(d, "init", "--quiet", "--template=", "--object-format=sha1")
        for cfg in ["allowFilter", "allowAnySHA1InWant"]:
            restore.git(self.repo, "config", "uploadpack." + cfg, "true")
        self.data = {PUBLIC:b"aaa", DUPLICATE:b"aaa", SOURCE:b"source", LOCAL:b"kept"}
        self.files = {}
        for name, blob in self.data.items():
            path = self.repo / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(blob)
            self.files[name] = record(blob, {SOURCE:"archive", LOCAL:"kept"}.get(name, "published"))
        restore.git(self.repo, "add", ".")
        restore.git(self.repo, "-c", "user.name=Fixture", "-c", "user.email=test@example.invalid",
                    "commit", "-qm", "Fixture")
        self.sha = restore.git(self.repo, "rev-parse", "HEAD").decode().strip()
        restore.git(self.root, "hash-object", "-w", "--stdin", data=self.data[LOCAL])
        self.manifest = self.root / restore.MANIFEST
        self.manifest.parent.mkdir(parents=True)
        self.write_manifest()
        origin = mock.patch.object(restore, "ORIGIN", self.repo.as_uri())
        origin.start()
        self.addCleanup(origin.stop)

    def write_manifest(self):
        self.manifest.write_text(json.dumps(dict(schema=1, repository=restore.REPOSITORY,
                                                 sourceCommit=self.sha, files=self.files)))

    def test_pinned_source_full_restore_and_idempotency(self):
        # Move the branch tip. Materialization must keep using the pinned commit.
        (self.repo / PUBLIC).write_bytes(b"new")
        restore.git(self.repo, "-c", "user.name=Fixture", "-c", "user.email=test@example.invalid",
                    "commit", "-qam", "Later change")
        sha, records = restore.load_manifest(self.root)
        with mock.patch.object(restore, "BATCH_OBJECTS", 1):
            restore.restore(self.root, records, sha)
        for name, data in self.data.items():
            self.assertEqual((self.root / name).read_bytes(), data)
        self.assertNotEqual((self.root / PUBLIC).stat().st_ino, (self.root / DUPLICATE).stat().st_ino)
        with mock.patch.object(restore, "fetch", side_effect=AssertionError):
            restore.restore(self.root, records, sha)
            restore.restore(self.root, records, sha, verify_only=True)
        self.assertFalse(list(self.root.glob(".archive-*")))

    def test_select_only_asked_for_assets(self):
        records = restore.select(self.files, ["public/assets/cards/", PUBLIC, SOURCE])
        self.assertEqual(list(records), [PUBLIC, SOURCE])
        with self.assertRaises(ValueError):
            restore.select(self.files, ["public/assets/car"])
        with self.assertRaises(ValueError):
            restore.restore(self.root, records, self.sha, verify_only=True)
        restore.restore(self.root, records, self.sha)
        self.assertFalse((self.root / DUPLICATE).exists())
        self.assertFalse((self.root / LOCAL).exists())

    def test_r2_dedup_and_kept_file(self):
        blobs = {self.files[name]["key"]:data for name, data in self.data.items()}
        with mock.patch.object(restore, "r2_get", side_effect=lambda item: blobs[item["key"]]) as get:
            restore.restore(self.root, self.files, self.sha, r2=True)
            self.assertEqual(get.call_count, 2)
        restore.restore(self.root, self.files, self.sha, verify_only=True)

    def test_r2_credentials_never_in_args_or_environment(self):
        with mock.patch.dict(os.environ, R2_ACCESS_KEY_ID="test_id", R2_SECRET_ACCESS_KEY="testSecret"), \
                mock.patch.object(subprocess, "run") as run:
            restore.r2_get(self.files[PUBLIC])
            command = run.call_args.args[0]
            self.assertNotIn("testSecret", str(command))
            self.assertNotIn("R2_SECRET_ACCESS_KEY", run.call_args.kwargs["env"])
            self.assertNotIn("--location", command)
            self.assertEqual(command[-1], restore.BUCKET + self.files[PUBLIC]["key"])

    def test_never_clobber_edits(self):
        target = self.root / SOURCE
        target.parent.mkdir(parents=True)
        target.write_bytes(b"edited")
        with self.assertRaises(ValueError):
            restore.restore(self.root, self.files, self.sha)
        self.assertFalse((self.root / PUBLIC).exists())
        self.assertEqual(target.read_bytes(), b"edited")
        with self.assertRaises(FileExistsError):
            restore.save(self.root, [SOURCE], self.data[SOURCE], self.files[SOURCE])
        self.assertEqual(target.read_bytes(), b"edited")

    def test_refuse_symlinks_and_wrong_hashes(self):
        (self.root / "public").symlink_to(self.repo / "public", target_is_directory=True)
        with self.assertRaises(ValueError):
            restore.restore(self.root, self.files, self.sha)
        for key in ("sha256","oid"):
            item = dict(self.files[SOURCE])
            item[key] = "0" * len(item[key])
            with self.assertRaises(ValueError):
                restore.save(self.root, [SOURCE], self.data[SOURCE], item)
        self.assertFalse((self.root / SOURCE).exists())

    def test_reject_wrong_pinned_path_before_writing(self):
        self.files[PUBLIC] = self.files[SOURCE]
        with self.assertRaisesRegex(ValueError, "Source commit and archive differ"):
            restore.restore(self.root, self.files, self.sha)
        self.assertFalse((self.root / PUBLIC).exists())

    def test_manifest_validation(self):
        for name in ("public/assets/cards/../../app.webp", "/tmp/x.webp", "public/assets/cards/.git/x.webp",
                     "tools/card-templates/a.py", "tools/card-templates/a\\.jpg", ".github/demo.png"):
            with self.assertRaises(ValueError):
                restore.validate_path(name)
        self.files[SOURCE]["key"] = "source-archive/sha256/" + "0"*64
        self.write_manifest()
        with self.assertRaises(ValueError):
            restore.load_manifest(self.root)
        self.manifest.write_text('{"schema":1, "schema":2}')
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            restore.load_manifest(self.root)


if __name__ == "__main__":
    unittest.main()
