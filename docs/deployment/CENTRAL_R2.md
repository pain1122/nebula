# Central R2 source baseline

This describes the accepted central release of 2027-01-01. It supersedes the older runtime snapshot in PRODUCTION_OPERATIONS.md. It grants no permission to run jobs, apply schema, replace data or provision hospitals.

## What the source covers

Start from Git base f0a5ac3238a947eeb2402ec0de637fa0cc2b78b3. The adjacent r2-source.tsv identifies the final changed runtime sources, build inputs and tests relative to that base, with SHA-256 over checkout bytes. A dash denotes a removed file. Git metadata policy and this documentation are outside that list. Preserve .gitattributes on checkout, including mixed line endings in specific upstream and frozen files.

The PHP overlay order is December 20 (9 backend inputs from source change digest 0c1d49c5f2473de1b0cfbd6a932b4aa1dac845730dd7149ccd0d13bf0c44644a), branding v2 (6), localization a5 (24), then R2 (84). Later copies replace earlier files. Final attribution is 2, 3, 8 and 84 respectively. The 94-path comparison includes unchanged files and is not a complete image inventory. The inherited base image, operating system, installed Composer dependencies and private deployment settings are outside this source comparison. Composer inputs are unchanged.

| Accepted artifact | SHA-256 |
| --- | --- |
| R2 application image | 266bca3e6c59aaa8458e1f1063dd8d2c68638a3394ef6c66a9afede218dbf1c9 |
| 84-file overlay manifest | d19805135a80869f5a2510d1c5f9daf67fb95bb1dd9232cf25438e265f220d6c |
| 94-path comparison manifest | dd287d9f7ed8a6f891d961187e28002a6dbe96a9cb3ddac502eae9f10984ec00 |
| Panel manifest (925 files) | 34c88d5df306da7f106039ff9e240c4cbba35a8ed947c9be3a177c84ab357874 |
| Panel index.html | 5984d99982ceb9c8880048495ff3996195aa8b119e8f81149de2a82d9671ec84 |
| Panel assets/index-MQTu3HE3.js | 0062b7aceaf693d61b64f3b018abbc0cd396ce6f86e1bb0ddbd6deb41c64d74a |

The production image was built from an existing private image and a scoped overlay. R2 corrected the staged source permissions to 0755 directories and 0644 files inside the private staging boundary. A fresh Docker build from this repository does not establish image identity. Never recursively relax permissions on storage, credentials or private staging parents.

## Panel reproduction

Use a clean checkout with Node 24.19.0 and npm 11.17.0 in frontend. Use npm ci --ignore-scripts with the committed lock, then npm run typecheck and npm run build. Supply these public build inputs explicitly, including an empty API base. An absent variable can change the generated entry hash. No private environment file, evaluation PDF, sample download or generated build belongs in Git.

    VITE_BACKEND_URL=same-origin
    VITE_API_BASE_URL=
    VITE_ARTICLE_AUDIENCE_VIEW=1
    VITE_DEFAULT_LOCALE=fa
    VITE_FALLBACK_LOCALE=en
    VITE_EDITORIAL_PDF_READER=0

Verify all 925 relative paths and hashes against the protected production manifest before treating a rebuild as identical. A matching entry alone is insufficient. The feature flag name is historical. Authored title and body presence for a locale govern new translations. Taxonomy label localization does not translate article bodies.

PDF.js (pdfjs-dist 6.5.438, Apache-2.0) supplies the worker, fonts, maps and supporting assets. Keep the license and asset-specific notices emitted by scripts/pdfjs-assets.mjs. The reader uses the vendored StPageFlip page-flip 2.0.7 module directly. Its MIT notice, integrity values and lifecycle patch are described in frontend/src/vendor/stpageflip/README.md and LICENSE. Retain public/third-party-notices/stpageflip-2.0.7-LICENSE.txt and existing third-party notices. Evaluation products and sample PDFs are excluded.

## Deployment boundary and rollback

The accepted main ledger has 39 migrations. The four new central migrations relative to this base are the three 2026_12_30 audience and display-label migrations numbered 000002 through 000004 and the 2027_01_01_000001 private upload migration. Their presence in Git does not authorize a migration. Do not enable dormant provisioning, shared catalog, OTP, SMS, PDF release, local preview, scanner, or publishing paths on this baseline. Their independent prerequisites and additional schemas are excluded. Native hospital activation requires separate qualification. Leave real account and access settings untouched.

For an authorized change, compare owner-scoped fingerprints, ledger, route and asset manifests and restore a backup in isolation first. Retain the prior image and static release. Verify Laravel bootstrap as www-data and actual FPM readiness before a targeted gateway reload. Verify immutable assets before switching index.html last. Require /up 200, /api/site-appearance 200 JSON and guest /api/auth/me 401 JSON with Accept application/json. Check authenticated administration and reading in each locale, publication acknowledgement bound to the exact revised version, preserved historical holds and the 14 protected fingerprints. Reject guest HTML success, missing assets or unexpected data changes.

On failure restore the previous pinned image and panel entry with matching assets, repeat health and identity checks and stop promotion. Preserve additive tables and current owner records. A database restore requires a separate reviewed recovery decision. Keep backups, runtime manifests, credentials and receipts outside the repository.
