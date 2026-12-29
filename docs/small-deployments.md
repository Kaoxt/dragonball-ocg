# Small Cloudflare deployments

## Source and history

`Kaoxt/dragonball-ocg` contains the application, catalog, review records and deployment tools. The original repository, `Kaoxt/dragonball`, retains the earlier Git history and the pinned source snapshot. Preserve it for recovery. Port reviewed code changes from old branches individually. Merging the old history into this repository would import the large files again.

Keep the bucket `dragonball-card-assets` private. The existing Worker routes only public image paths listed in the generated package to verified WebP objects. The source archive has no public route. Keep prior objects available for rollback, including older WebPs referenced by the source archive.

## Restore a local workspace

Install dependencies with `npm ci`. For an application-only change, use the deployment tools and the verified image manifest. To see a selected image locally, materialize that path first. The restore command defaults to the pinned public source, verifies the source tree and rechecks every file against its Git ID, SHA-256 and size. Existing files that differ are left untouched and cause an error.

```sh
python3 tools/deployment/restore-archive.py --check-manifest
python3 tools/deployment/restore-archive.py --prefix public/assets/cards/android-007-blasted-land.webp
npm run dev
```

On a trusted machine, use `--r2` for a direct private restore with curl supporting AWS Signature Version 4. Supply R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY through the environment. Keep these credentials out of Git, client code, test fixtures, and untrusted jobs. No R2 keys are needed on GitHub Actions.

A full checkout needs roughly 58 GB plus temporary pack, dependency and test space. The following commands restore all archived files and check the local result before tests.

```sh
python3 tools/deployment/restore-archive.py
python3 tools/deployment/restore-archive.py --verify-only
npm test
npm run check
```

## Image records

- `tools/deployment/source-archive.json` links each removed source path to the pinned backup commit, Git blob ID, SHA-256, size and object key. Some paths reuse an identical file still in this repository. Other paths reuse verified public image objects or private sources under `source-archive/sha256/`.
- `tools/deployment/archived-cards.json` holds regular and foil image references. The workflow checks these against the corresponding archive records. Source updates must have a matching verified recovery path in the archive.
- `tools/deployment/restored-score.json` records the approved display and download pairs. Use the existing approved proof and `upload-restored.mjs` process to verify both images before updating the registry. Preserve the original Saiyan audit pairs. Keep the masters and approval records for newer Restored Score artwork in their separate private archive.

Avoid committing large binaries. The ignore rules and Security checks guard both the public card directory and the native artwork folders. Never commit secrets or signed URLs.

## Build and publish

Security checks run on pull requests and main pushes. They check dependencies, application behavior, packaging and CodeQL. A cold run, changed audit inputs, weekly schedule or manual full audit restores all archived files and runs the artwork suites. Compatible site updates reuse a verified proof. News and CSS updates use the same checked deployment. Arena browser tests restore the fixtures they need.

A successful main push supplies a tested production artifact. The publisher checks the source SHA, creates a separate production history on first use, and appends only small packages to `cloudflare-production`. Do not merge source history into production or force-push the package branch.

For a local packaging test, commit the source first and choose a new output directory outside the checkout.

```sh
node tools/deployment/package-release.mjs ../production-check
cd ../production-check
npm ci
npm test
npm run check
```

## Cloudflare cutover and rollback

Use the existing `dragonball` Worker. Keep the production domain, routes, Durable Objects, secrets and bucket bindings unchanged. Once the new production branch has passed its checks, connect the following build configuration.

| Setting | Value |
| --- | --- |
| Repository | `Kaoxt/dragonball-ocg` |
| Production branch | `cloudflare-production` |
| Other branch builds | Disabled |
| Root directory | `/` |
| Build command | `npm ci --include=optional && npm test && npm run check` |
| Deploy command | `npm run deploy` |
| SKIP_DEPENDENCY_INSTALL | `1` |

Preserve the existing account ID and Workers Builds token with Worker deployment and private R2 access. The deployment validates immutable assets and records verification checkpoints and releases. The generated Worker uses the existing CARD_ASSETS binding. Do not expose the source archive through the Worker.

By default a successful Cloudflare build check triggers URL verification. Set the GitHub Actions repository variable `CLOUDFLARE_CONNECTED` to `true` to wait for the Worker in the publishing workflow instead. The first verification uses the last verified backup package from migration. The optional `CLOUDFLARE_MIGRATION_BASE` variable selects a different verified backup package. Run **Verify production URLs** on main for the first build. Confirm the actual domain serves the new release marker, catalog and expected images. A successful package publication alone does not establish this.

If the deployment fails, keep or restore the last verified Worker version and reconnect the previous production branch if needed. Preserve both repositories and all previous R2 keys until live verification and rollback checks are complete.
