"""Restore immutable artwork without adding the archive to this repository's Git history.

The default public backup needs Git and no credentials. On a trusted computer with
private R2 read access, --r2 uses curl's SigV4 support. Neither mode replaces files.
"""

import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time


ROOT = Path(__file__).resolve().parents[2]
MANIFEST = "tools/deployment/source-archive.json"
REPOSITORY = "Kaoxt/dragonball"
ORIGIN = f"https://github.com/{REPOSITORY}.git"
BUCKET = "https://c258dd1982f4b993816f209b2b7b57b5.r2.cloudflarestorage.com/dragonball-card-assets/"
BATCH_BYTES = 256 * 1024**2
BATCH_OBJECTS = 512
WORKERS = 3


def unique_object(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError("Duplicate field or archive path in manifest")
    return obj


def validate_path(name):
    if any(not re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9_. -]*", s)
           or s.endswith((" ", ".")) for s in name.split("/")):
        raise ValueError(f"Unsafe archive path: {name!r}")
    if name.startswith("public/assets/cards/") and name.endswith(".webp"):
        return
    if name.startswith(("tools/card-templates/", "tools/card-corrections/")) and re.search(
            r"\.(?:webp|png|svg|gz|jpg|pdf|ttf|otf|raw|part[0-9]+)$", name, re.I):
        return
    raise ValueError(f"Unexpected archive path: {name}")


def load_manifest(root):
    raw = json.loads((root / MANIFEST).read_bytes(), object_pairs_hook=unique_object)
    if (not isinstance(raw, dict) or set(raw) != {"schema", "repository", "sourceCommit", "files"}
            or type(raw["schema"]) is not int or raw["schema"] != 1
            or raw["repository"] != REPOSITORY or not isinstance(raw["sourceCommit"], str)
            or not re.fullmatch("[0-9a-f]{40}", raw["sourceCommit"])
            or not isinstance(raw["files"], dict) or not raw["files"]):
        raise ValueError("Invalid source archive manifest")
    records = raw["files"]
    names = set()
    by_oid = {}
    for name, item in records.items():
        validate_path(name)
        if name.casefold() in names:
            raise ValueError(f"Archive path collision: {name}")
        names.add(name.casefold())
        if (not isinstance(item, dict) or set(item) != {"oid", "size", "sha256", "key"}
                or type(item["size"]) is not int or not 0 < item["size"] <= 100 * 1024**2
                or not isinstance(item["oid"], str) or not re.fullmatch("[0-9a-f]{40}", item["oid"])
                or not isinstance(item["sha256"], str) or not re.fullmatch("[0-9a-f]{64}", item["sha256"])):
            raise ValueError(f"Invalid archive record: {name}")
        oid, digest = item["oid"], item["sha256"]
        if item["key"] not in (f"git/{oid}", f"sha256/{digest}.webp", f"source-archive/sha256/{digest}"):
            raise ValueError(f"Storage key differs from digest: {name}")
        if by_oid.setdefault(oid, item) != item:
            raise ValueError(f"Inconsistent duplicate blob: {name}")
    for name in names:
        if any(part.as_posix() in names for part in Path(name).parents):
            raise ValueError(f"Archive file also used as a directory: {name}")
    return raw["sourceCommit"], records


def select(records, prefixes):
    if not prefixes:
        return records
    selected = {}
    for prefix in prefixes:
        prefix = prefix.rstrip("/")
        matches = {k: v for k, v in records.items() if k == prefix or k.startswith(prefix + "/")}
        if not matches:
            raise ValueError(f"No archived files match: {prefix!r}")
        selected.update(matches)
    return selected


def destination(root, name):
    path = root
    for part in name.split("/"):
        path /= part
        if path.is_symlink():
            raise ValueError(f"Symlink in destination: {name}")
    if path.exists() and not path.is_file():
        raise ValueError(f"Invalid destination: {name}")
    return path


def verify(data, item, name):
    if (len(data) != item["size"] or hashlib.sha256(data).hexdigest() != item["sha256"]
            or hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest() != item["oid"]):
        raise ValueError(f"Archive content mismatch: {name}")


def save(root, names, data, item):
    verify(data, item, names[0])
    for name in names:
        path = destination(root, name)
        path.parent.mkdir(parents=True, exist_ok=True)
        # Publish a complete, verified file without replacing local edits or
        # hard-linking independent copies of an editable source to each other.
        with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".restore-") as tmp:
            tmp.write(data)
            tmp.flush()
            os.chmod(tmp.name, 0o644)
            os.link(tmp.name, path)


def git_env():
    # Never pass credentials or inherit the runner's checkout authentication.
    env = {k: v for k, v in os.environ.items() if k.lower() in {
        "path", "systemroot", "http_proxy", "https_proxy", "no_proxy", "all_proxy", "ssl_cert_file",
    }}
    env.update(GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull, GIT_TERMINAL_PROMPT="0",
               GIT_NO_LAZY_FETCH="1", GIT_ALLOW_PROTOCOL="https" if ORIGIN.startswith("https:") else "file")
    return env


def git(directory, *args, data=None):
    return subprocess.run(["git", *args], cwd=directory, env=git_env(), check=True,
                          input=data, stdout=subprocess.PIPE).stdout


def fetch(directory, *args, data=None):
    git(directory, "init", "--quiet", "--bare", "--template=", "--object-format=sha1")
    git(directory, "remote", "add", "origin", ORIGIN)
    for attempt in range(3):
        try:
            git(directory, "-c", "protocol.version=2", "-c", "fetch.negotiationAlgorithm=noop",
                "-c", "fetch.unpackLimit=1", "-c", "fetch.fsckObjects=true", "fetch", "--quiet",
                "--no-write-fetch-head", "--no-tags", "--no-recurse-submodules", "--no-auto-maintenance",
                "--refmap=", "--filter=blob:none", *args, data=data)
            return
        except subprocess.CalledProcessError:
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)


def check_tree(root, commit, records):
    # Only trees and the pinned commit enter this temporary repository.
    with tempfile.TemporaryDirectory(dir=root, prefix=".archive-tree-") as directory:
        fetch(directory, "--depth=1", "origin", commit)
        listing = git(directory, "ls-tree", "-rz", commit)
    paths = {}
    for entry in listing.split(b"\0"):
        if entry.startswith(b"100644 blob "):
            head, path = entry.split(b"\t", 1)
            paths[os.fsdecode(path)] = head.split()[2].decode()
    for name, item in records.items():
        if paths.get(name) != item["oid"]:
            raise ValueError(f"Source commit and archive differ: {name}")


def groups(pending, records):
    batch, total = [], 0
    for oid, names in pending.items():
        size = records[names[0]]["size"]
        if batch and (len(batch) >= BATCH_OBJECTS or total + size > BATCH_BYTES):
            yield batch
            batch, total = [], 0
        batch.append(oid)
        total += size
    if batch:
        yield batch


def fetch_batch(root, records, pending, batch):
    # Keep independent, short-lived packs so disk usage stays close to the
    # uncompressed checkout size even on a full 50+ GB artwork run.
    with tempfile.TemporaryDirectory(dir=root, prefix=".archive-pack-") as directory:
        fetch(directory, "--stdin", "origin", data="".join(oid + "\n" for oid in batch).encode())
        with subprocess.Popen(["git", "cat-file", "--batch"], cwd=directory, env=git_env(),
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE) as proc:
            for oid in batch:
                item = records[pending[oid][0]]
                proc.stdin.write((oid + "\n").encode())
                proc.stdin.flush()
                if proc.stdout.readline() != f"{oid} blob {item['size']}\n".encode():
                    raise ValueError(f"Missing or incorrect Git object: {oid}")
                data = proc.stdout.read(item["size"])
                if proc.stdout.read(1) != b"\n":
                    raise ValueError(f"Incomplete Git object: {oid}")
                save(root, pending[oid], data, item)
            proc.stdin.close()
            if proc.wait():
                raise RuntimeError("Git could not read the complete batch")


def r2_get(item):
    # Fixed origin, no redirects, credentials passed only on stdin. curl
    # signs each private request using its built-in AWS Signature Version 4.
    access, secret = (os.getenv(k, "") for k in ("R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"))
    if any(not re.fullmatch(r"[A-Za-z0-9+/=_-]+", value) for value in (access, secret)):
        raise ValueError("Set R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY for --r2")
    env = git_env()
    return subprocess.run([
        "curl", "--disable", "--silent", "--show-error", "--fail", "--proto", "=https",
        "--connect-timeout", "20", "--max-time", "150", "--retry", "3",
        "--max-filesize", str(item["size"]), "--aws-sigv4", "aws:amz:auto:s3",
        "--config", "-", "--url", BUCKET + item["key"],
    ], env=env, input=f'user = "{access}:{secret}"\n'.encode(), check=True,
       stdout=subprocess.PIPE).stdout


def restore(root, records, commit, verify_only=False, r2=False):
    pending = {}
    need = 0
    # Stop before writing anything if a destination differs from the archive.
    for name, item in records.items():
        path = destination(root, name)
        if path.is_file():
            if path.stat().st_size != item["size"]:
                raise ValueError(f"Existing file differs from archive: {name}")
            verify(path.read_bytes(), item, name)
        elif verify_only:
            raise ValueError(f"Missing local archive file: {name}")
        else:
            pending.setdefault(item["oid"], []).append(name)
            need += item["size"]
    if not pending:
        print(f"Verified {len(records):,} existing files.")
        return
    if shutil.disk_usage(root).free < need:
        raise ValueError(f"Restore requires at least {need:,} bytes free plus temporary pack space")
    print(f"Restoring {need:,} bytes from {len(pending):,} distinct blobs.", flush=True)
    if not r2:
        check_tree(root, commit, records)
    for oid in list(pending):
        names = pending[oid]
        item = records[names[0]]
        if item["key"].startswith("git/"):
            save(root, names, git(root, "cat-file", "blob", oid), item)
            del pending[oid]

    def fetch_one(oid):
        item = records[pending[oid][0]]
        save(root, pending[oid], r2_get(item), item)

    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        if r2:
            jobs = pool.map(fetch_one, pending)
        else:
            jobs = pool.map(lambda batch: fetch_batch(root, records, pending, batch), groups(pending, records))
        for index, _ in enumerate(jobs, start=1):
            if index % (250 if r2 else 10) == 0:
                print(f"Completed {index} {'R2 downloads' if r2 else 'Git batches'}.", flush=True)
    print(f"Verified {len(records):,} archive paths.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prefix", action="append", help="Restrict to a file or directory. Repeat as needed.")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check-manifest", action="store_true", help="Validate metadata only, offline.")
    mode.add_argument("--verify-only", action="store_true", help="Check existing local files, offline.")
    mode.add_argument("--r2", action="store_true", help="Read the private bucket on a trusted machine.")
    args = parser.parse_args()
    commit, records = load_manifest(ROOT)
    chosen = select(records, args.prefix)
    if args.check_manifest:
        print(f"Valid archive manifest. {len(chosen):,} of {len(records):,} paths selected.")
    else:
        restore(ROOT, chosen, commit, args.verify_only, args.r2)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError) as error:
        sys.exit(f"Restore failed: {error}")
