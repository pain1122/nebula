# WordPress content intake and lighter media selections

Later November19: both replacement exports have arrived and reconciled; SQL intake is closed. Follow [completed media intake and selected-file handoff](wordpress-media-intake-complete-2026-11-19.md) and [curated text-bound measurements](wordpress-curated-body-dry-run-2026-11-19.md). Do not repeat the historical export/generation instructions below.

November19,2026, Asia/Tehran. Five filtered result exports are received. The user reports the former final media query is too heavy for the source server. That query is removed from the reusable selection file; do not rerun it or request exports05-09 again. No WordPress SQL, application import, migration, source configuration/index change, worker or media download was executed by the assistant.

## Received data

| File | Bytes | Parsed rows | SHA256 |
| --- | --- | --- | --- |
|public-content.sql|39519898|4450|`a89fa5a65b9eb8fc0ff770080287a4213f0e6b40976a5d07e7c92e202743c427`|
|content-metadata.sql|63989278|16030|`ef614ffa009aeb6c945a83789485a29f3bbbf41d12f95ea14e34801bb36ec39f`|
|article-terms.sql|50757|412|`753d8d83a386478bcaef8c14cdc4d4db40d6684d50b11fd47b38fb52a80da4b5`|
|content-term-links.sql|69349|4451|`4a280a72137784b0dda56e11297ba9adf34a9c889baae0114daee91383cd61c9`|
|recommendation-options.sql|4175|49|`0f191803197c8b449ce21607ba04dd5f5427fccbe1fc30aab0cee223be22aae3`|

Original root exports are retained and explicitly Git-excluded. A separate bounded data-only reader handled these larger files:128MiB per file,8MiB row bound, literal values only, strict known result columns and explicit opt-in for the terms file's positional rows. This does not weaken the earlier1MiB inventory reader. No SQL/PHP/serialized objects were executed. Existing installed parse5 parsed HTML inertly, without script execution, URL fetching or new dependencies.

The terms export labels positional INSERTs with the wrong table name and omits a column list. Its nine values match the requested terms projection;412 category/tag records and all4451 term links reconcile against source content IDs. It was read strictly as that declared result shape, never restored or inferred as postmeta. There are no missing content/term owners in the received links. No re-export is required for this format issue.

## Findings relevant to conversion

- Content contains4313 published blog posts and137 screenings. The source inventory counts reconcile. The49 selected option rows include11 curated article pointers across nine populated recommendation lists; all11 targets are present as blog posts. Alcohol/family-history lists are empty in this snapshot. Actual matching code/default/AND/OR behavior remains unestablished.
- Source home/siteurl are `https://profile.sapiba.ir`; the recorded source timezone is `Atlantic/Azores`. Preserve raw local/GMT timestamps and flag their interpretation; do not copy that timezone into the Checkupino runtime or silently relabel historical local dates as Tehran.
- There are796 valid Elementor JSON records. Both body HTML and builder data need deliberate supported conversion; source CSS/JS must not be imported as executable behavior.
-169 raw bodies exceed the target's current20,000 UTF16-unit bound; the longest is191,155 units. Eight of the11 curated article bodies exceed that raw bound. This is before normalization/sanitization, not proof that every cleaned body exceeds it. Never truncate; measure retained content and propose a bounded change only if necessary.
- A title-keyword review heuristic flags1634 blog titles with casino/slots/gambling-related words. Examples include explicit casino promotion, and some media URLs use gambling domains. This is a classification flag, not a diagnosis of compromise or a deletion rule. Preserve every source row; do not automatically publish unreviewed out-of-scope content. Curated medical article targets provide a useful small-batch starting set without declaring other rows invalid.
- Pregnancy/diet/sexual-activity gaps remain as recorded in the [initial inventory](wordpress-source-inventory-2026-11-19.md). Actual screening values preserve `1: ...`, zero minimums and radio2 values. In a rule selector, unspecified may mean no restriction rather than an unknown patient fact; only the legacy matching implementation can settle this. Do not equate the two or enable personal matching during import.

Private immutable scan: `.local/wordpress-import/content-scan-2026-11-19-1795081539776.json`. Private review ledger: `.local/wordpress-import/content-review-2026-11-19.json`. They bind fingerprints, scope counts, candidate media reasons, URLs, observed rule values and flagged/curated article IDs. They are not shipped application content or clinical approval.

## Replacement for the heavy query

The former query combined correlated EXISTS checks with a metadata-value CAST/REGEXP comparison across attachments. That shape can cause repeated metadata work; this is an inference from the query, not a measured source EXPLAIN. No attempt was made to retry it, add indexes or alter the source server.

Local parsing collected3303 unique candidate media IDs from received public-content thumbnails/screening icons, same-source HTML image references/gallery IDs and Elementor media references. It also recorded5450 same-source media URLs; URL-only and foreign-origin references may require later exact resolution. IDs are candidates, not a claim that every object exists, is eligible or has scan evidence.

The prepared local file `.local/wordpress-import/media-export-2026-11-19.sql` contains **two SELECTs**:

1. `media-attachments`: attachment headers for the exact candidate-ID list, restricted to attachment/inherit/password-free records.
2. `media-metadata`: only original-file-path/alt metadata for those same eligible IDs, using a direct post-ID join.

There is no correlated subquery, metadata-value CAST or REGEXP in the replacement. No full attachment-library or postmeta export is requested. Run each SELECT separately in phpMyAdmin and export its complete result as SQL or UTF8 CSV, optionally compressed. Save as `media-attachments.sql` / `media-metadata.sql`, preferably under ignored `.local/wordpress-import/`. Exact root-name exclusions also protect those expected filenames. The old five successful selections stay closed; do not repeat them.

The checked-in [generator](../../scripts/content/wordpress/build-media-selection.mjs) only emits SQL text. It validates purpose/prefix/unique positive integer IDs, verifies current source-file fingerprints and writes exclusively to a new SQL file under the private working folder. It refuses overwrite. The current prepared file is already generated; do not rerun generation into its existing path. Source scan/manifest files are private and must be restored or regenerated from the real exports on another PC; do not fabricate them.

If smaller batches are needed, this local-only command creates a different250-ID-per-batch file; it does not execute the queries:

```powershell
node scripts/content/wordpress/build-media-selection.mjs .local/wordpress-import/media-manifest-2026-11-19.json .local/wordpress-import/media-export-small-2026-11-19.sql 250
```

Offline synthetic SQLite checks cover both replacement predicates, private/password/type/unrelated-ID and metadata exclusions, batching and malformed-manifest refusals. The generated production-sized file contains two SELECTs and exactly the3303 scan-bound IDs. These are local correctness checks, not measured source performance or MariaDB execution. No source result for either replacement SELECT is accepted yet.

## Resume

Receive/fingerprint the two media results, then reconcile returned objects, missing/ineligible IDs and URL-only/foreign-host references. Media file bytes and real admission remain separate. Continue the mapping/dry-run with explicit content classification, retained-body-length and legacy rule-semantic decisions; no bulk publication, schema activation or personal matching has been authorized here. CURRENT_TASK5/6 remain deferred. Original content and evidence stay recoverable.
