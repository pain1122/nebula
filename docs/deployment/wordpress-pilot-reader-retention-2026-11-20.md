# WordPress pilot compatible reader retention

November 20, 2026, Asia/Tehran. The operator retained the compatible PHP and Velzon pair at 17:30:29 Tehran. Read-only verification passed for both archives, both exact image identities, 22 archived backend files and the five compiled panel files named in the receipt. The [native MySQL gate](wordpress-pilot-native-mysql-2026-11-20.md) and [ordinary article body policy](article-body-policy-2026-11-19.md) remain the baseline.

The user later raised the article ceiling to 500,000 UTF-16 units. The operator retained the expanded pair at 19:22:51 Tehran. The live catalog is at revision 23 with six Sapiba drafts and two imported categories.

## Verified 500,000-unit receipt

The private receipt is `.local/wordpress-import/pilot-reader-candidate-1795189945831/retention.json`, SHA-256 `8179821ddb816d6134089d71b48c09bd9b33bf7cf65329d0193245e563dfe64f`. Both archives, both OCI image IDs, 22 backend files and the five checked panel files match. The compiled panel has the 500,000-unit, 2,000,000-byte and 8 MiB limits, full Preview and the publication-hold contract.

The operator selected `sha256:98793154280a76650909f8ef18e9ad5d61180f94abd6ae8598aa7f45e2cae65f`. The healthy served panel, editor route, four JS assets and backend health matched at 19:30:20 Tehran. The prior image remains under its rollback tag. The private `panel-active.json` in the same directory records the checks under SHA-256 `a1f514def08c75ba8ccfeb90414957e5c21c28b27a5a7eb247a83cdf59e1d97a`. The prepared package and eight first-batch bindings still match, with the selector clear.

## Earlier 250,000-unit receipt

The private receipt is `.local/wordpress-import/pilot-reader-candidate-1795183055069/retention.json`, SHA-256 `e5a435dc705fc2b624a76bd73611c1be1379fb39acbb116dbdee305a28c43c21`. It binds 2,009 frontend inputs and the candidate `checkupino-admin:wp-pilot-compatible-1795183055069` at `sha256:8700df9cf44a2cd275d42f22ccee7e8782a3612bb2bff6380a0bb2eb136f85e6`. Archive hashes and sizes match, the OCI indexes identify the exact local images and the archived panel has the new body limits, Preview and import hold. The private archives stay with the receipt.

As of the review, backend and panel health return HTTP 200. The PHP runtime and the served panel still use their original images. Catalog revision 15 and the two-job fingerprint match the native acceptance. The import migration row and three tables are absent. The pilot package selector is empty and both recommendation flags are false. The six existing immutable article versions fit the previous panel's read limits, with at most 187 UTF-16 units per body and 787 bytes of translation JSON.

## Read-only findings

- The existing `checkupino_app` uses PHP image `sha256:18eb9257e28f6dc11d59abba7691fe37b1d334a2429ce2be3b5cfb7b1a09f746` and binds this workspace at `/var/www`. Its current source reads the complete accepted Farsi specimen for WordPress source ID 24288 at the reduced 20,000-UTF-16-unit and 80,000-UTF-8-byte writer bounds. The 153,892-unit stored body matches the accepted content hash.
- The served `checkupino_prod-admin-1` uses image `sha256:37c324728ec70f108db96c62af65a90001796f76adf7ce719bdf21178b64dc58`. Its assets lack the new paired body limits and import publication-hold contract. A fresh compiled panel is required for the compatible pair.

## Completed operator build

From the project root in PowerShell, run the [retention script](../../scripts/content/wordpress/retain-pilot-readers.mjs). The preflight is read-only and has passed. Retention builds the existing `frontend/Dockerfile` admin target for the local API origin `http://localhost:8080` with Farsi as the default locale and English as fallback. It checks the compiled assets in a temporary offline read-only container. The running backend and panel keep their existing container and image IDs.

~~~powershell
node scripts/content/wordpress/retain-pilot-readers.mjs --retain
~~~

A successful run prints the path to `retention.json` in a new ignored `.local/wordpress-import/pilot-reader-candidate-<timestamp>/` directory. Keep it with both archives.

| Artifact | Contents |
| --- | --- |
| `backend-runtime-source.tar.gz` | The running backend's bound application source, configuration, routes, migrations, Blade views, entry points and installed Composer dependencies. The archive excludes environment files, database dumps, live storage and caches. |
| `reader-images.tar` | The exact PHP runtime image and the new panel image under a unique `checkupino-admin:wp-pilot-compatible-*` tag. |
| `retention.json` | Both archive hashes, image IDs, article limits, native and ordinary receipt hashes, bound PHP source hashes, the frontend build-input hash and asset hashes for the long body, Preview and hold markers. |

## Scope of the proposed panel switch

The operator completed this switch. The block below records the activation procedure.

The served and candidate bundles share the existing patient dashboard and profile dialog, bookmark and archive API, questionnaire prefill, health layout and reservation behavior. Their representative assets match after normalizing build-generated chunk references. The source edits since the served build affect the article limits, Preview, translated import hold and schedule guard. The compiled questionnaire detail incorporates its existing sanitizer directly after the article code stops sharing that chunk. The shared entry and route bundles also have changed chunk references. This scope comparison is static. The full EN/Farsi Velzon Preview still needs served browser verification.

The switch targets the local `checkupino_prod` service `admin` on port 3000, using the retained image and existing local API at port 8080. The operator keeps the previous image under a dedicated tag before pointing the normal local tag at the candidate. Run the following from the project root and paste the new `retention.json` path when prompted.

~~~powershell
$pilotRetentionPath = Read-Host 'Path to the new retention.json'
$pilotRetained = Get-Content -LiteralPath $pilotRetentionPath -Raw -Encoding UTF8 | ConvertFrom-Json
if ($pilotRetained.retained -ne $true -or $pilotRetained.panel.compatible -ne $true -or
    $pilotRetained.article_limits.body_utf16_units -ne 500000 -or
    $pilotRetained.article_limits.body_utf8_bytes -ne 2000000 -or
    $pilotRetained.article_limits.json_bytes -ne 8388608) { throw 'Select the verified 500,000-unit retention receipt.' }
$pilotCandidateTag = $pilotRetained.panel.tag
$pilotCandidateId = $pilotRetained.panel.id
if ($pilotCandidateTag -notmatch '^checkupino-admin:wp-pilot-compatible-[0-9]+$' -or
    $pilotCandidateId -notmatch '^sha256:[a-f0-9]{64}$') { throw 'The retained panel identity is invalid.' }
$pilotPreviousId = 'sha256:37c324728ec70f108db96c62af65a90001796f76adf7ce719bdf21178b64dc58'
$pilotLocalTag = 'checkupino-admin:local'
$pilotPreviousTag = 'checkupino-admin:wp-pilot-before-1795183055069'
$pilotCompose = @('--project-name', 'checkupino_prod', '--env-file', '.env.production', '--file', 'docker-compose.prod.yml')

$pilotServed = docker container inspect checkupino_prod-admin-1 --format '{{.Image}}'
if ($LASTEXITCODE -ne 0 -or $pilotServed -ne $pilotPreviousId) { throw 'The served panel changed. Review it first.' }
$pilotImages = @(docker image inspect $pilotLocalTag $pilotCandidateTag --format '{{.Id}}')
if ($LASTEXITCODE -ne 0 -or $pilotImages[0] -ne $pilotPreviousId -or $pilotImages[1] -ne $pilotCandidateId) {
    throw 'One of the approved local image tags changed.'
}
$pilotResolved = docker compose @pilotCompose config --images admin
if ($LASTEXITCODE -ne 0 -or $pilotResolved -ne $pilotLocalTag) { throw 'The admin service resolves a different image.' }
docker image tag $pilotLocalTag $pilotPreviousTag
if ($LASTEXITCODE -ne 0) { throw 'The prior panel image could not be retained.' }
docker image tag $pilotCandidateTag $pilotLocalTag
if ($LASTEXITCODE -ne 0) { throw 'The candidate could not be selected.' }
docker compose @pilotCompose up -d --no-deps --no-build --pull never --force-recreate --wait --wait-timeout 60 admin
if ($LASTEXITCODE -ne 0) { throw 'Admin activation failed. Check the retained prior tag before retrying.' }
$pilotActive = docker container inspect checkupino_prod-admin-1 --format '{{.Image}}'
if ($LASTEXITCODE -ne 0 -or $pilotActive -ne $pilotCandidateId) { throw 'The served panel did not match the candidate.' }
$pilotActive
~~~

Confirm the printed candidate ID and actual served entry and article asset hashes. Check the EN/Farsi Preview controls in the ordinary editor before applying the five longer drafts.

## Rollback boundary

The prior panel `checkupino-admin:wp-pilot-before-1795183055069` is the switch rollback while the live catalog fits its old read limits. Verify its exact previous ID above, tag it back to `checkupino-admin:local` and use the same scoped Compose command. Once higher-limit versions are stored, use an archived pair that supports their complete stored sizes. Review extraction of the backend archive in a separate directory and match its bound source hashes. The local PHP service binds the workspace at `/var/www`, so restoring the readers requires the retained application code and PHP image. Preserve live storage, environment, mounts, unrelated work, immutable versions and populated import bindings and checkpoints.

Both attended batches are complete. The [approved package](wordpress-pilot-persistence-source-2026-11-20.md#sapiba-article-import) now has 11 verified drafts and four categories. The fixed plan gives WordPress post 20295 a verified 53,419-unit Farsi body, category 6, the original blood-pressure pointer, and media, shortcode and recommendation-freshness holds. Inspect the full content, ordering, language fallback, links, SEO and terms through signed-in staff Preview before publication review. The fixed eleven-article pilot stays the regression anchor.
