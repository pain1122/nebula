# WordPress curated image bundles received

November19,2026, Asia/Tehran. The user returned both browser-collected ZIPs in the project root and reports deleting the temporary public PHP helpers. Deletion is user-reported, not independently checked against the source host. All eleven SQL exports, the theme and this first curated image batch are now received. No further hosting action is required for this batch.

## Reconciliation

| Bundle | Requested / exact files | Original bytes | SHA256 of returned ZIP |
| --- | --- | --- | --- |
| `wordpress-profile-images.zip` |13/13|6,041,770|`2756a6873618ce75fb84e96b917e0550daf8529889199f4dc9142f2a64d5b196`|
| `wordpress-main-images.zip` |91/91|5,029,306|`7527f12abe124310e503b59e77cfc71fa3241210dc77d56a5b53ce9a27ea1d7f`|

Both reports are `COMPLETE`. Their collector hashes exactly match the generated per-site helpers; their manifest hashes match the original embedded per-site requests. Every requested path appears once, each file's actual uncompressed size/SHA256 matches its report, and each exclusive private extraction passes a read-back hash. There are no extra archive entries, duplicate names, unresolved references or filename substitutions. Original ZIPs remain unchanged in the root, excluded from Git and Docker build contexts.

This is104 unique files/11,071,076 uncompressed bytes, comprising98 JPEGs and6 PNGs. All104 pass bounded isolated header inspection and GD decoding; reported/detected MIME values match. No pair has identical bytes. The largest file is1,742,637bytes at2576x1782pixels. This first batch does not supply all3301 exported attachment candidates, the227 metadata-labelled WebP files or unrelated source media.

## Filename and visual review

All104 images were inspected on six generated contact sheets; the two doubtful cases were also opened individually and checked against their original article placement. The illustrations/covers appear consistent with the source educational topics. This is a coarse visual/content-association check, not clinical validation or pixel-level comparison to the old rendered site.

- The verified filename is `Diabetes-diagnosis-blood-sugar-level-1024\u062800-300x205.jpg`, with `\u0628` representing the single source character. Source article 20634 uses it for a blood-glucose category illustration. Preserve the exact source path.
- `healthyfoods3-300x199.jpg` actually depicts alcohol. Source article20743 places it beside alcohol-related text, so its misleading basename is not evidence that it should be replaced with a food picture. Preserve the mapping and use meaningful editorial labels separately.
- Several images are deliberately low-resolution text-heavy charts or branded booklet covers with legacy QR codes. Preserve originals, avoid inventing larger equivalents and keep source-content/branding review separate from the technical transfer. No chart threshold, diagnosis, recommendation or source website was edited.

## Isolation, evidence and limits

Only bounded ZIP data was read; source PHP/SQL/WordPress were not executed. Intake checks ZIP entry counts/sizes, names, duplicates, symlink/special-file attributes, exact requested paths and helper/manifest/file fingerprints before staging files. GD work used the existing approved image `sha256:a48b0c0b60fc1e5b59685dd0d6a6fece0aec8119b9b5f854dbd1f3f2497b3094`, UID33, network none, read-only root/input mounts, no capabilities, no-new-privileges,256MiB memory/no extra swap,1CPU/16PIDs and bounded tmpfs. Only its new private intake directory was writable; no application environment, vendor, database, sockets, source theme or patient records were mounted.

The first attempt used the archive-test image18eb9257, which lacks GD, and stopped before decoding the first image. That attempt and its single verified copy remain preserved under `.local/wordpress-import/image-bundle-intake-2026-11-19/`. A capability preflight was added and the corrected run used a new exclusive directory; no old output was overwritten or original ZIP changed.

Current private evidence is under `.local/wordpress-import/image-bundle-intake-2026-11-19-verified/`: `intake-receipt.json`, both original collection reports, exact image copies, six contact sheets, per-image thumbnails and doubtful-image source-context checks. `image-intake-closeout-2026-11-19.json` binds the final local evidence and preserves the user-reported cleanup boundary. These files remain private and outside build contexts.

The read-only container check found static admin/four SeaweedFS services running; backend/db/Redis/Nginx, parser, scanner, checker and worker are stopped. Those states were not changed. No Compose/build/pull/install, live upload, queue processing, clean/published verdict, application media admission, migration or import occurred. Hash/header/GD success is not antivirus or full application-parser acceptance.

## Next

Continue the source-only versioned conversion/mapping dry-run with these verified file identities, preserving body images/alt/relationships and explicit unresolved cases. Prepare the paired larger article/sanitizer/editor/read bounds needed by five curated bodies; no silent truncation. Exact source-binding/run/checkpoint schema and writer/actor/publication/rollback policy still need a concrete package and any missing migration/apply authorization. Require current real scanning and ordinary content/media admission before any imported image becomes accessible in Checkupino. CURRENT_TASK5/6 remain deferred; clinical rules are not activated by receipt of source content.
