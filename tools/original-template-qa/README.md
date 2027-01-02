# Original Template visual review

For Kaoxt/dragonball-ocg. This check applies to the Original Template release path. It runs before upload and at registry validation once installed. A registry-only test cannot analyze artwork that lives outside Git. Both the local scan and traceable visual review are required.

## Prepare a kit

Use a trusted Node 22.12+ or Node 24 environment. Use sharp 0.35.6 for the local scanner and the model regressions. Install sharp in the private GuardR01 directory outside the repo if needed. For example, run npm install --prefix "$GUARD" --no-save --package-lock=false sharp@0.35.6 and run the private copy of check.cjs. The registry test and uploader guard require only built-in Node modules.

Each KIT contains masters/ID.svg, display/ID.webp, hd/ID.webp and site/r2-manifest.json in the existing Original Template format. PRINTS has one reference per ID named ID.jpg, ID.jpeg, ID.png or ID.webp. Use the actual print of the matching set, number and edition. Keep all media and private paths outside the repository.

## Scan every release

From the repo or the extracted GuardR01 directory, use absolute paths for the shell variables. Choose a fresh OUT per kit and revision.

    node tools/original-template-qa/check.cjs scan "$KIT" "$PRINTS" "$OUT"

The scan checks file sets, manifest hashes, URLs and dimensions. It compares display and HD at a common size, inspects recognized inline SVG portrait assets, detects known clipped sources, tests upper silhouette loss against the closest supported mask and flags suspiciously flat edges. It also flags large color or texture differences between side bands of the card and print. Hard failures stop release. Flags require an explanation. The repository uploader separately verifies lossless WebP structure.

## Inspect and record

Open OUT/review.html locally with the kit and print references in place. Inspect every print, display and HD file. Check the small headshot and main drawing independently. Use the zoom views, check the protected artwork and edges against prior approvals, inspect all corners, symbols, text, power stages and print background, and verify intentional crops. The scanner does not recognize characters or infer artistic intent. Browser refresh clears unfinished work. Save the exported review.json separately for each kit.

A named reviewer must actually inspect each item. For an approved deliberate crop or harmless alert, record a specific note. An absent headshot requires confirmation. If any discrepancy remains, correct the source, re-export both sizes, and repeat the scan. Do not create bulk approvals or mark unseen images as checked.

    node tools/original-template-qa/check.cjs approve "$KIT" "$PRINTS" "$OUT/review.json" "$KIT/site/qa-receipt.json"

Approval repeats the scan, checks card IDs, all four decisions, notes and content fingerprints. A changed image, print or SVG invalidates a prior review. Existing reports and receipts are never overwritten. Keep stale records outside the new kit. Copy the verified receipt to the checkout named by its batchFingerprint.

    key=$(node -p 'require(process.argv[1]).batchFingerprint' "$KIT/site/qa-receipt.json")
    mkdir -p "$REPO/tools/original-template-qa/receipts"
    cp "$KIT/site/qa-receipt.json" "$REPO/tools/original-template-qa/receipts/$key.json"

Only the reviewer label, notes, card IDs, findings and hashes in a receipt enter Git. Use a public-safe reviewer label and keep notes free of personal information. Run the repository checks. Do not copy scans, HTML, absolute paths, private artwork or credentials into Git.

    cd "$REPO"
    node --test tests/original-template-qa.test.mjs
    node tools/deployment/upload-original-template.mjs --dry-run "$KIT"

## Enforcement and limits

The upload hook checks the stored evidence and rehashes both WebPs and the native SVG before any R2 write. Dry run and readback remain usable without a new receipt. The registry test accepts unchanged pairs from the locked starting registry. Once a card has evidence, only a reviewed pair is accepted. Reverting to an unreviewed prior pair requires fresh review. Removals retain the existing fallback behavior. Keep the test in the normal required checks for every registry publication. Review evidence and changes to these controls in code review. Evidence binds bytes to recorded decisions and does not authenticate a person.

This is a release check. It cannot observe out-of-band changes to a bucket, force a branch protection setting or watch a live site. Complex SVG structures, flattened illustrations, silhouettes on the sides and opaque overlays may require manual inspection even when geometry is clear. Color and texture thresholds are approximate and may flag foil, scan lighting and print misalignment. Always apply native template, CRD, protected-region, V3 and Hi-Tech review rules independently. No command in this validator publishes a card.
