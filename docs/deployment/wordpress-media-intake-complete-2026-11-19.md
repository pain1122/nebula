# WordPress SQL intake complete; selected source files next

Latest November19: theme and both curated browser-image ZIPs are received; no additional custom plugin or hosting action is needed for this batch. [The104-file intake](wordpress-image-bundles-received-2026-11-19.md) verifies exact paths/helper/manifest/file hashes,98 JPEG/6 PNG decodes and coarse visual review. The user reports deleting the public helpers. Follow [static theme semantics](wordpress-theme-mapping-2026-11-19.md), then source-only conversion/versioned mapping and paired larger text bounds. Real scanning/application admission, broader media bytes and persistence/apply remain open. Previous receipt-status paragraphs below are historical.

November19,2026, Asia/Tehran. Both replacement media exports are received and reconciled. All11 requested SQL result exports are now available: four initial inventories, five content selections and two replacement media selections. Do not request or rerun those selections. The former heavy query10 remains removed. No source SQL restore, application import, migration, worker or WordPress write was performed by the assistant.

## Completed reconciliation

| File | Bytes | Rows | SHA256 |
| --- | --- | --- | --- |
|media-attachments.sql|533613|3301|`4f28ba2358d7b39b4d17ab281c06a8a6a1dff0a0b0efddd27aeffab0746a0aaa`|
|media-metadata.sql|208766|3301|`8de07da0910eae082f4763994cc8385de640dfaa42fc032305ad2a5f0292c024`|

Every returned attachment is in the3303-ID request, with no duplicate attachment IDs. Every metadata row has a returned owner and the requested field shape. Two candidate IDs,26657/26661, did not return; their references are Elementor entries on source articles26603/26514, outside the curated11-article set. Missing versus ineligible/deleted cannot be distinguished from the filtered result alone. Preserve them as unresolved; no deletion or replacement is inferred and they do not block the curated batch.

Source MIME metadata reports2876 JPEG,198 PNG and227 WebP. All3301 records have a unique safe relative file path; no conflicting path/alt records or duplicate source paths were found. No attachment-alt metadata was present; authored inline alt text remains separate.3074 paths have currently supported JPEG/PNG MIME labels;227 WebP remain outside the current admission scope. These are metadata classifications only: no file bytes, MIME sniff, checksum, scan, decode, freshness or storage/publication acceptance exists yet.

Private reconciliation receipt: `.local/wordpress-import/media-reconciliation-2026-11-19-1795088441379.json`. Original exports remain unchanged in the root and explicitly ignored by Git. The [earlier intake report](wordpress-content-intake-2026-11-19.md) retains the five content hashes, count/link reconciliation, lighter query rationale and content-quality flags.

## Confirmed upload roots and exact file lists

The user confirmed File Manager/FTP access and **separate upload folders for both sites**. Preserve origin plus relative path as source identity; do not merge roots or infer an alias from matching basenames.

| Site | Requested files for the curated batch | Prepared private list |
| --- | --- | --- |
|profile.sapiba.ir|13 metadata-backed JPEG/PNG files across the11 curated articles|`.local/wordpress-import/curated-image-paths-2026-11-19.txt`|
|sapiba.ir|91 distinct inline image paths actually referenced by curated body HTML|`.local/wordpress-import/legacy-inline-image-paths-2026-11-19.txt`|

The13 first-site files are not the complete inline-image inventory. The91 main-site paths were absent as exact paths in the first site's returned metadata. Six have apparent resized-name candidates, which is not proof of shared files; no automatic substitution was accepted. One legacy Elementor placeholder is recorded separately and is not requested as genuine article media. Existing builder JSON adds two first-site image references already covered by the13-file list. The selected104 paths have no case-only collisions.

Confirmed private manifest: `.local/wordpress-import/curated-source-files-confirmed-2026-11-19.json`; the earlier unconfirmed draft is retained. Lists preserve exact decoded UTF8 path names and directory structure, with no remote fetching. Copy only the listed files from each site's own uploads root. Keep the two sites separate in archives; missing files stay explicit rather than being replaced by similarly named images.

Suggested incoming archives, under ignored `.local/wordpress-import/`:

- `wordpress-profile-images.zip`:13 listed files from the profile site's uploads, preserving year/month directories.
- `wordpress-main-images.zip`:91 listed files from the main site's uploads, preserving year/month directories.
- `wordpress-profile-code.zip`:active theme/child-theme and custom recommendation-plugin PHP/source for **profile.sapiba.ir**, including required parent/includes if applicable. Only source inspection is needed; no WordPress installation, root configuration, credentials, users or patient data is required. Do not execute upstream PHP.

Code is needed to establish actual article-list selection and screening defaults/AND/OR/exclusion behavior, including radio2 and missing/zero values. ACF field definitions and editor conditional_logic alone cannot establish those semantics. Main-site theme code is not currently required for the profile's matching logic.

## Independent progress and next slice

The [curated-body dry-run](wordpress-curated-body-dry-run-2026-11-19.md) measures text retention and target bounds without importing data. Six normalized text candidates fit present bounds; three exceed writer bounds and two exceed the current sanitizer input bound. Paired bounded writer/reader/editor/sanitizer handling is needed before the full curated set can be stored without loss. Images and source-code semantics remain pending.

Next collect the selected source files, inspect code as data, finish the versioned mapping/dry-run and prepare the exact minimum persistence/actor/publication/rollback package. Any new source/live migration still needs its concrete authorization; prior article approvals are retained. No personal recommendation activation or section5/6 rehearsal is implied. All source rows,1634 title-review flags,227 unsupported-format records and unresolved references remain recoverable.
