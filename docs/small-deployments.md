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
- `tools/deployment/card-replacements.json` lists approved corrections to existing regular, foil and legacy classic pairs. The original archive remains the recovery source. The package applies each correction at the same two paths and updates the catalog's URL versions for regular and foil images. The Original Template preference keeps the existing `classic` value. It uses the converted pair first, then the restored Score pair, then V3 if neither exists.

Avoid committing large binaries. The ignore rules and Security checks guard both the public card directory and the native artwork folders. Never commit secrets or signed URLs.

## Original Template batches

Keep the reviewed kit outside Git. Check the kit checksums and the conversion pairs in `tools/deployment/original-template.json` against its `site/r2-manifest.json`. Keep the original entries in `restored-score.json`. Review the supplied preflight before running it. From the production checkout, use a trusted session with the restricted R2 edit token supplied securely as `CLOUDFLARE_API_TOKEN` for upload and remote verification.

```sh
node /private/kit/site/preflight.mjs "$PWD"
node tools/deployment/upload-original-template.mjs --dry-run /private/kit
node tools/deployment/upload-original-template.mjs --upload /private/kit
node tools/deployment/upload-original-template.mjs --verify /private/kit
```

The uploader checks both files before writing, leaves existing objects untouched and verifies R2 readbacks. After verification, publish through the normal workflow. Check both sizes and the V3 switch on the live site, including an unconverted card. To revert a conversion, remove the affected conversion registry entry and release again. Preserve both sets of assets.

## Card image batches

Keep a routine batch in its own push to main. After reviewing every changed card and verifying its display and HD exports with the appropriate uploader, commit only the affected entries in `original-template.json`, `restored-score.json` or `card-replacements.json` under `tools/deployment/`. The automated checks verify IDs, paths, formats and bytes. A reviewer still needs to compare the artwork, printed name, number, rules and layout with the approved references.

When the last artwork audit still applies, the ordinary release reuses it. If earlier application work is waiting for a full audit, **Card image batch** can publish the new pairs on the verified live site. It checks the previous registries, shared card files, production verification status and public release marker. It tests the live package with just the regenerated card manifests, catalog, viewer and marker. A newer registry or production revision stops the pending publication. Unrelated application updates continue through **Security checks**.

Mixed pushes, removals, changes to shared card inputs, and releases without a verified live baseline stay with the ordinary workflow. Changes to the source catalog, shared templates or engine still need their full checks. The weekly audit stays in place. The first release that installs new deployment tooling also needs a full audit.

For a separate image release, `public/release-version.json` retains the verified application commit in `source`, gives the image commit in `cardSource` and sets `imageOnly` to true. This release cannot certify pending application changes. R2 checks both files of a changed pair before deployment, including a previously unchanged companion. **Verify production URLs** checks both public image sizes and the affected card page. Confirm this job succeeded before reporting the batch as live.

## Routine site changes

Push to main as usual. To check a local commit before pushing, compare it with a previous source revision.

```sh
node tools/deployment/site-release.mjs compare origin/main
```

The command compares committed Git trees only and defaults to the parent of HEAD. An empty `protectedPaths` list means the two revisions can share a verified artwork audit. CI checks for a matching proof in the main branch cache, then tries the exact card source of the verified production package if the cache was evicted. Missing or invalid evidence requires a full run.

Common changes to forums, accounts, mail, deck presentation, Arena screens, site banners, and their reviewed regression tests reuse the proof. Application tests, card page checks, dependency audit, CodeQL, packaging and production checks still run. The publisher sends changed files and verifies changed URLs. A change to a protected file in the same commit still requires new evidence. Examples include the source catalog, shared viewer, card rules, deck store and codec, native templates, history, dependency files, verification tools and unclassified paths. Use `compare` to see which inputs changed. Preserve all dependent files in the same release.

## Correct an existing archived card

Start with the current approved display and download files. Save the before and after WebPs in separate `before/` and `after/` folders in the private export directory. Preserve each path relative to `/assets/cards/`. Put a binary grayscale PNG of the same dimensions in `masks/` at the corresponding path. White pixels allow changes. For example, the download of a foil named `example.webp` uses `before/downloads/foil/example.webp`, `after/downloads/foil/example.webp` and `masks/downloads/foil/example.png`.

The private proof JSON has `schema` 1 and a `cards` array. Each reviewed entry contains `id`, `variant` (`regular`, `foil` or `classic`), `approved` set to true, and separate `display` and `download` records. Each record needs the current file's SHA-256 in `previous`, the new `sha256`, `bytes`, `width`, `height`, `lossless` set to true, the PNG's `maskSha256`, the exact `changedPixels` count, and `changedOutsideMask` set to zero. Retain the approved proof, masks, before and after files and editable masters together in the private archive.

Use a trusted machine with Python 3 and Pillow. A dry run works offline. For upload, supply the existing restricted R2 token through `CLOUDFLARE_API_TOKEN`.

```sh
node tools/deployment/upload-replacements.mjs --dry-run /private/proof.json /private/exports
node tools/deployment/upload-replacements.mjs --upload /private/proof.json /private/exports
git diff -- tools/deployment/card-replacements.json
```

The uploader verifies both sizes and decoded pixels before writing. It only uploads missing content and checks each object by reading it back. Review and commit the registry change. Keep the original archive records and source catalog intact. Deployment checks new objects against the committed pair, reuses prior checks for unchanged files and verifies the changed live URLs. To undo a correction, restore the previous entry or remove that pair to return to its original archived version. Keep prior objects in R2 for rollback.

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

Both publishers call **Verify production URLs** by default and wait for the Worker build of the exact package. An explicit `CLOUDFLARE_CONNECTED=false` disables automatic verification. The first verification uses the last verified backup package from migration. The optional `CLOUDFLARE_MIGRATION_BASE` variable selects a different verified backup package. Run **Verify production URLs** on main to recheck a build manually. Confirm the actual domain serves the new release marker, catalog and expected images. A successful package publication alone does not establish this.

If the deployment fails, keep or restore the last verified Worker version and reconnect the previous production branch if needed. Preserve both repositories and all previous R2 keys until live verification and rollback checks are complete.
