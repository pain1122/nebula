# WordPress pilot draft persistence source delivery

November 20, 2026, Asia/Tehran. The approved [draft-persistence proposal](wordpress-draft-persistence-proposal-2026-11-19.md) is implemented for the fixed eleven-article, four-category pilot. The operator approved starting the scoped live work with a rollback snapshot. The single migration applied successfully. The separate six-post mapping stays outside this pilot.

All seven [operator-run native MySQL cases](wordpress-pilot-native-mysql-2026-11-20.md) passed, with exact source bindings and matching live catalog and queue observations. The [compatible reader pair](wordpress-pilot-reader-retention-2026-11-20.md) is retained and archive verification passed.

## Sapiba article import

The requested delivery uses this export's title, body and taxonomy. Use the existing package builder and the [one-off browser script](../../scripts/content/wordpress/apply-sapiba-article-pilot.js) for the 11 verified posts and four categories. The initial pass uses posts 20634, 21162, 21220, 21323, 23799 and 23839 and their required categories 6 and 8. All six bodies fit the current panel's write limits. The compatible panel is available for Preview of the five longer drafts when the operator selects it.

The operator-authorized migration ran in the existing `checkupino_app` against `checkupino`. It added migration row 32 in batch 8. The signed-in operator saved six drafts and categories 6 and 8 through the attended script. The catalog advanced from revision 15 to 23. All eight records have one native version, matching audit and binding data, and exact package taxonomy. All six Farsi titles and bodies match the accepted ordinary preparation byte for byte. The six articles are held drafts. The original catalog entities and the two-job fingerprint match the rollback snapshot.

The private `first-six-verified.json` in the rollback packet records the target IDs, version and content hashes. It also joins six ACF source targets to native draft IDs and lists five pending source targets. Clear `ARTICLE_IMPORT_PILOT_PACKAGE_SHA256` from the local `.env` after the attended pass.

At 19:37:53 Tehran the second pass verified five more drafts and categories 3 and 7 in the same import run. Catalog revision 30 contains all 15 expected checkpoints. Every article has an exact Farsi title and body, one native draft version and an enforced publication hold. The first eight records, original catalog entities and two-job fingerprint match their earlier receipts. The selector is clear. The full private receipt `pilot-import-verified.json` has SHA-256 `5677dcd70e2df4b69c62ece1d23c01b3f1c982ec32615ea28cba4ef4bd69f902` and records all 11 native ACF target versions for review.

The private rollback packet is `.local/wordpress-import/sapiba-live-1795186773292/`. It contains `rollback.json`, the pre-migration data-only `article-catalog-before.sql` for the six native article tables and migration ledger, and `migration.json`. The migration can be reverted through its exact path while all three import tables are empty. Once there are writes, use the native archive and retire actions on the exact new IDs, preserve version and audit history, and clear the package selector to stop further imports. Restore the snapshot in isolation for recovery work.

Use the signed-in administrator's public ID for `$pilotActor`. The local panel browser console can obtain it from the existing session.

~~~javascript
(await (await fetch("http://localhost:8080/api/auth/me", { credentials: "include" })).json()).data.public_id;
~~~

Build and stage one package for the approved 11-post scope so later calls use the same category bindings. Set the printed digest as the `ARTICLE_IMPORT_PILOT_PACKAGE_SHA256` value in the app's `.env`. The live app reads it on the next request.

~~~powershell
$pilotOutput = '.local/wordpress-import/sapiba-drafts'
$pilotApproved = 'storage/app/private/article-import/approved'
node --max-old-space-size=256 scripts/content/wordpress/build-pilot-import-package.mjs $pilotOutput $pilotActor 20295 20634 20743 21162 21220 21323 22204 22832 23799 23839 24288
if ($LASTEXITCODE -ne 0) { throw 'The Sapiba package could not be built.' }
$pilotPackage = Get-ChildItem -LiteralPath $pilotOutput -Filter '*.json' -File
New-Item -ItemType Directory -Path $pilotApproved -Force -ErrorAction Stop | Out-Null
Copy-Item -LiteralPath $pilotPackage.FullName -Destination $pilotApproved -ErrorAction Stop
$pilotPackage.BaseName
~~~

Load the one-off script in the signed-in local panel browser console, then call it with the digest. If it returns 423, confirm the existing password at `http://localhost:8080/confirm-password` and rerun the same call. It prints each WordPress source key and the committed Checkupino ID, version and hash. A repeat call reads committed results and continues with pending items.

~~~javascript
await applySapibaArticlePilot("<approved package SHA-256>", [20634, 21162, 21220, 21323, 23799, 23839]);
~~~

The operator activated the [verified 500,000-unit panel](wordpress-pilot-reader-retention-2026-11-20.md#verified-500000-unit-receipt) and completed the second pass with the same package and browser script. The call below records its exact post scope.

~~~javascript
await applySapibaArticlePilot("<approved package SHA-256>", [20295, 20743, 22204, 22832, 24288]);
~~~

This pass reuses category 6 and creates categories 3 and 7 before saving five new drafts. Use the returned article IDs to join the source ACF lists to [the existing Checkupino rule mapping](wordpress-recommendation-full-preview-2026-11-19.md). Keep the freshness and pregnancy holds in the candidate output. Native rule authoring requires published target versions, so the linked candidates are for review while their target articles are drafts.

## Delivered behavior

- One additive migration creates `article_import_runs`, `article_import_bindings` and `article_import_items`. Unique keys bind each source identity, local target, package and run item. Target shape and restricted foreign keys protect bindings. The rollback checks the three tables before dropping anything and refuses a populated or partial schema.
- The selected package digest, exact bytes, source key and designated admin are verified. Only a real authenticated admin/root session can use the opt-in. Taxonomy creation retains the ordinary recent-password, confirmation and reason checks. The writer reads draft data and category dependencies from the private package. Ordinary endpoints keep their established URL and request shape.
- The ordinary catalog, actor and target locks precede the import checks. The first item verifies the approved initial revision and entity fingerprint. Within the same ordinary transaction, a successful new item writes the version, catalog revision, audit, binding and checkpoint. Category dependencies must have an exact committed version in the same run. The ordinary audit includes the run UUID in `batch_id` and keeps body text out of the audit snapshot.
- Reconciliation reads the committed outcome and current target under the catalog lock. A replay with a fresh ordinary revision returns the same public ID and version with `replayed: true`. A changed local draft, changed dependency, unbound slug collision or another run's binding returns a conflict. This first scope implements new root categories and new drafts plus exact replay. Later source updates and metadata-only refreshes belong to reviewed synchronization packages.
- Imported media and shortcode holds stay on the binding through ordinary editor saves and after the package is deselected. The common editorial publish check covers direct publish, composed publish, schedule creation and due delivery. English and Farsi action contexts recognize the hold. The served milestone remains the full draft in ordinary staff Preview. Publication-hold release and recommendation activation remain separate reviewed actions.

## Private package and attended API

The [package builder](../../scripts/content/wordpress/build-pilot-import-package.mjs) verifies `plan-v3`, the target snapshot, the accepted ordinary results and the five original export fingerprints. It includes the requested article IDs and their required category records, deduplicated. It writes only a new ignored directory and prints the digest and source keys.

```powershell
$pilotActor = '<designated existing admin public ULID>'
node --max-old-space-size=256 scripts/content/wordpress/build-pilot-import-package.mjs .local/wordpress-import/approved-item-set $pilotActor 20295 22832
```

The package example uses an explicit two-article subset for illustration. Use the separately reviewed ID set and designated actor for any eventual apply. The runtime selector `ARTICLE_IMPORT_PILOT_PACKAGE_SHA256` defaults to empty. It selects one approved hash after separately authorized staging in `storage/app/private/article-import/approved/<sha256>.json`. The app reads that exact file and never accepts a request-supplied path or content override. The isolated source-check package uses a synthetic actor and stays under ignored local evidence.

In an authorized pilot operation, use the existing session, CSRF and ordinary authority flow. Obtain the revision and status on the generic create context for the appropriate kind. Use the same query after an uncertain write response.

```text
GET /api/admin/article-taxonomies/write-context?package_sha256=<digest>&source_key=sapiba-profile-wordpress:category:6
GET /api/admin/articles/write-context?package_sha256=<digest>&source_key=sapiba-profile-wordpress:post:20295
```

The corresponding existing `POST /api/admin/article-taxonomies` or `POST /api/admin/articles` uses the following envelope. The `source_key` must match the endpoint kind. Post the category first and use the fresh article revision after that commit.

```json
{
  "expected_revision": "<from the matching write-context>",
  "confirmed": true,
  "reason": "Authorized WordPress draft pilot",
  "import": {
    "package_sha256": "<approved digest>",
    "source_key": "sapiba-profile-wordpress:post:20295"
  }
}
```

Creation returns HTTP 201. A fully reconciled replay with a fresh revision returns HTTP 200. Context reports `pending`, `applied` or `conflict` with a reason. `eligible` indicates a pending item can create a new target. An applied outcome reports its target public ID, version and hashes. A stale revision returns HTTP 409 and calls for a read first. A repeat request cannot adopt an unbound slug. The initial catalog comparison includes the accepted entity projection. A changed baseline calls for a fresh reviewed plan.

## Verification and native gate

The isolated PHP gate passed **10 tests and 139 assertions**, including long Farsi content, rollback on audit and checkpoint errors, exact replay, dependency and slug conflicts, actor and package checks, the accepted catalog projection and all publication paths. The frontend parser check accepted the English/Farsi hold in both contexts. All 48 fixed-pilot and six-post mapping tests passed. The package builder reproduced the same digest with the requested IDs in reverse order and refused an outside-pilot ID before writing output. The existing backend was stopped during this source verification. The operator's services remained in their observed states.

The [source verification command](../../scripts/content/test-wordpress-import-pilot.ps1) uses the existing pinned local PHP image, UID33, network disabled, read-only source mounts, a private temporary storage directory and SQLite `:memory:`. The regular article suites can be selected with `-IncludeOrdinary`. The verification container receives neither `.env` nor the WordPress exports.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/content/test-wordpress-import-pilot.ps1
```

The [native receipt](wordpress-pilot-native-mysql-2026-11-20.md) covers a separate empty test schema with pinned images and synthetic admin and content fixtures. The table records the source contract exercised by that gate and the remaining served Preview check.

| Native case | Required evidence |
| --- | --- |
| Exact additive DDL | InnoDB tables, unique keys, restricted FKs and binding target check. Empty down succeeds and populated down refuses before any drop. |
| Competing first delivery | Two independently authenticated requests for the same revision and source item. Exactly one commits a version, audit and checkpoint. The losing request reconciles the same public ID through the read context. |
| Partial resume and failure | Confirm a category first. Force a late ordinary audit or item-checkpoint refusal in the disposable schema, prove no article or audit residue, restore the harness condition and repeat the exact article request. The first category and its checkpoint survive. |
| Concurrent operator edits | Competing edits, approval actor revocation and slug/dependency changes produce conflict or authority refusal. Prior target versions and an unrelated published article and bookmark retain their identities and contents. |
| Long bodies and readers | Exercise long Farsi imported text and the ordinary long bilingual JSON fixture under compatible readers. Check full Preview, source hashes, immutable prior versions and whole-translation fallback. |
| Publication holds | Verify direct, composed and scheduled refusal, including due delivery of a synthetic armed row. Confirm normal publication remains available for an unbound ordinary draft. |

The verified pilot is complete at 11 drafts and four categories. Its exact native ACF targets are ready for review. The existing rule editor requires published article targets. The operator owns heavier lifecycle commands.
