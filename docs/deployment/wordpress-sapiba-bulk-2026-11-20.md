# Sapiba bulk article import

The operator accepted the live pilot previews and completed the bulk import. Run `fc12d8f8-3597-428b-9298-dc3362fabf03` created **785 held Farsi drafts and 40 categories** and reused four exact pilot category versions. All 825 writes are verified at catalog revision 855. The catalog contains 798 articles, 45 categories, one tag and one legacy topic. The export's 3,517 later non-Farsi rows are listed for language and editorial review, including the 1,634 title-review rows. The 137 screenings remain deferred.

The [preparer](../../scripts/content/wordpress/prepare-sapiba-bulk.mjs) reads the five exact exports as data and checks them against the accepted pilot. It uses the verified Elementor text for 22748, the accepted paired bodies and paragraph/link samples, and the ordinary HTML mapping for the rest. The six specimens keep their verified body hashes. Imported articles carry their source publication holds, including Elementor review. The shared ACF lists still resolve to the 11 pilot draft versions and supply no pointers to this batch. Thumbnails, media admission, and clinical activation remain deferred.

## Recorded bulk command

The private package under `.local/wordpress-import/sapiba-bulk-2026-11-20/` has SHA-256 `37d97db7b10bbe61c7359c1ac2d8716111435a515704671061a2498a0db5dd3e`. The actual local app passed `--check` for all 825 items at catalog revision 30. The same folder holds `review.json`, `catalog-before.json`, and the data-only `rollback-before.json` with SHA-256 `30bed0ee49afc514ee22cfeb892c8940708da100da21033d5909c59ac580f43d`. The original pilot receipts are historical evidence. Use this new rollback snapshot for this run.

The attended PowerShell command used the existing PHP container and the same approved admin as the pilot. The [bulk runner](../../scripts/content/wordpress/apply-sapiba-bulk.php) prompts for the password in a terminal with echo disabled.

```powershell
$sapibaBulkFile = '.local/wordpress-import/sapiba-bulk-2026-11-20/bulk.json'
$sapibaBulkDigest = '37d97db7b10bbe61c7359c1ac2d8716111435a515704671061a2498a0db5dd3e'
docker exec -it --user 33:33 --workdir /var/www checkupino_app php scripts/content/wordpress/apply-sapiba-bulk.php --apply $sapibaBulkFile $sapibaBulkDigest
```

Each committed item printed its source key, native identity, version and hashes. The final output reported 825 completed items at revision 855. The runner checks the immutable digest and prior checkpoints for interrupted runs. This run completed in one pass.

## Rollback

Run the same command with `--archive-imported` in place of `--apply` only when intentionally rolling back this package. It archives this run's unchanged drafts, then retires unchanged new categories that are free of other active references. It processes children before parents and reports edited items and categories still in use. The original articles, reused categories, immutable history and audit records are preserved. An archived run stays closed. The data-only snapshot is intended for isolated recovery.

## Verified before apply

The actual MySQL app accepted the read-only preflight, including all 785 titles, visible bodies and ordered links, and saved the scoped rollback snapshot. Isolated SQLite passed 173 tests and 1,723 assertions, including cross-run category reuse, parent-child taxonomy, multi-category drafts, publication holds, exact replay and catalog conflict handling. The 48 source parser and mapping tests passed. The bulk writer is bound inside the attended CLI process. The existing web pilot selector retains its original scope.

## Verified after apply

The read-only MySQL check matched all 825 bindings, checkpoints and audit records. All 785 Farsi titles and bodies matched through the ordinary stored reader, along with 894 pinned category links and the publication holds. Forty active new categories matched their source labels and descriptions, with ten child categories attached to their expected parents. All six reviewed samples matched their accepted body hashes. The 13 pre-existing articles, their versions and taxonomy records, all 15 pilot checkpoints and both queued jobs matched the baseline. All 11 original Farsi drafts still match the native ACF target receipt.

The private `acceptance.json` in the bulk folder records exact native IDs, versions, hashes and audit IDs. Its SHA-256 is `721114e818bb9a71568399b6ead7d18b32061e90999848d5e1ce721e144d6a44`. The separate rollback snapshot remains the pre-apply copy at revision 30.

## English-only editorial review

The operator requested keeping only the English rows from the 3,517 posts that were held for language review. The language pass kept **1,424 English rows**. The other **2,093 rows** were removed from the list. Their source IDs and language evidence are recorded in `excluded-language.json`. The five source exports and the completed import receipt are retained as evidence.

The scan used the pinned CLD3 detector in a local process on visible article text. It compared three body samples for longer posts. A manual check settled three uncertain cases. Post 45821 is English prose with Greek math notation. Post 46460 has an English title and Czech and Slovak prose. Post 48662 is a short English automated publishing test. [CLD3 project](https://github.com/google/cld3), [local WebAssembly binding](https://github.com/kwonoj/cld3-asm).

All 1,424 English rows remain on editorial hold after the scan. The flags include 1,007 gambling or betting posts, 940 with gaming references, 377 rows with repeated titles, 43 iframe embeds and two rows with inline event handlers. The counts overlap. Post 45225 promotes a Windows activator download. Post 48662 is titled “XML-RPC Test Post” and says “Automated test via XML-RPC.” Twenty-eight manual editorial checks also found off-topic or promotional material in the otherwise less obvious set. The export establishes these content findings. Source attribution would require source-side evidence.

The language and content review artifacts are `english-review.csv` and `english-review.json` under `.local/wordpress-import/sapiba-english-review-2026-11-20/`. The private `receipt.json` has SHA-256 `e7b09c069a1a5107bd7f44e6e803583f58eb00be71f94a0c57700093af86080a` and records the output hashes. The review produced zero application writes.

## Medical-title filter

The operator then limited the English queue to titles with a clear subject in medicine, health, patient care or medical research. The title-only check covered **1,424 rows and 1,095 distinct titles**. Medical-word matches referred to subjects such as casino VIP treatment, game design, general motivation and fishing promotions. The review also checked titles outside the obvious casino and gaming groups. Zero titles qualified, so the pending English import list is empty.

The active `eligible.json` and the 1,424 source ID exclusions are under `.local/wordpress-import/sapiba-english-medical-title-review-2026-11-20/`. The private `receipt.json` has SHA-256 `72b5c133dc9f70db8a06a483bd4895a825b0dce16c4b2bed08f1fd819b5b9f3f` and binds the earlier English review. The title filter produced zero application writes.

## Development library publication

On November 21, 2026, Asia/Tehran, the operator approved and authenticated publication of all 785 accepted Farsi drafts as stored. Thirty-two batches used the native editorial submit, review and publish actions. Each batch recorded the original row state before writing. The exact legacy import holds were restored within each transaction. Media admission and legacy shortcode rendering remain deferred.

The live catalog at revision 3243 has 798 published articles. All 785 new published version IDs and content hashes, 894 pinned category links, 40 imported categories and 2,355 editorial audits verified. The 11 linked pilot versions, two original articles, earlier taxonomy and import rows, and the two-job fingerprint matched their prior receipts. The bulk articles use the native patient library detail and category links. The nine ACF payloads retain the 11 original published targets. [Patient library](http://localhost:3000/panel/my/articles) · [ACF mapping](wordpress-acf-feature-comparison-2026-11-20.md#operator-selected-display-order)

The development app and panel health checks passed. The served admin image is `checkupino-admin:sapiba-dev-2026-11-21` at `sha256:aa578fc3c368f5976a45d15128dcec63863de14dd49a67c469585e729ccd5813`. The prior compatible panel is retained as `checkupino-admin:before-sapiba-rollout-2026-11-21` at `sha256:0bf2ac81c672f33bb37691507fa1df88d635293041cd591e78ef43fdd156afe9`.

The served library, a sample detail route and a category filter route returned HTTP 200. An anonymous request to the patient article API returned 401. The isolated PHP reader, bookmark and recommendation suites passed 42 tests and 472 assertions. The focused panel suites passed 35 tests. Signed-in browser verification remains open.

The private `.local/wordpress-import/sapiba-bulk-publication-2026-11-21/` directory contains 32 `rollback-before-*.json` snapshots, their matching publication receipts and `verification-20261121-154706-4a31ec87.json` with SHA-256 `94f33ebdce5a50c89c803d6fe2516844b174110ee9be3c7bb989f31feec22ec9`. The earlier pre-import snapshot and all source receipts are retained for isolated recovery.

## Thumbnails and article contents

November 21, 2026, Asia/Tehran. The thumbnail lookup joins `_thumbnail_id`, the image attachment GUID and `_wp_attached_file` for the exact accepted articles. It maps 793 covers on `profile.sapiba.ir`. Posts 26402, 26514 and 26603 have no featured-image reference. All 20 sampled JPEG, PNG and WebP URLs decoded in Chrome from `http://localhost:3000`. Direct covers are requested without a referrer. Admitted native thumbnails take precedence and failed image requests display the existing placeholder. The lookup is reproducible with [prepare-sapiba-article-presentation.mjs](../../scripts/content/wordpress/prepare-sapiba-article-presentation.mjs).

The cleanup verified all 796 native imported versions. It removes 644 exact Farsi Table of Contents headings and 399 standalone Farsi Contents lines, including lines next to surrounding prose. It preserves the article text, real headings and bibliography headings. The patient reader applies the cleanup to those imported versions before generating clickable contents from the H2, H3 and H4 headings in reading order. Posts without section headings omit the contents. The original versions and nine recommendation rules with 11 linked articles retain their verified identities and hashes. [Exact marker and reader logic](../../app/Services/Content/Import/SapibaArticlePresentation.php)

Run the [cleanup script](../../scripts/content/wordpress/cleanup-sapiba-contents.php) for a read-only check of the accepted versions. Its optional `--export` argument writes cleaned translations and before/after hashes to a new JSON file inside `.local/wordpress-import/`. The verified 644 clean copies are already available in `.local/wordpress-import/sapiba-article-presentation-2026-11-21/cleaned-articles.json`. This lets editors inspect or reuse the clean bodies while preserving the original snapshots and publication holds.

```powershell
docker exec --user 33:33 --workdir /var/www checkupino_app php scripts/content/wordpress/cleanup-sapiba-contents.php
```

The local static panel is healthy on `checkupino-admin:sapiba-article-presentation-dev-2026-11-21` at `sha256:da07c93004b8ef8c7c332466c3bdf721e69bcc2be397c87d7295ef0f6dcd155e`. Keep `checkupino-admin:sapiba-matching-dev-2026-11-21` for rollback. The signed-in browser checked source post 29538 in the English desktop and Farsi mobile shells. Its real cover decoded at 874 pixels wide. All nine contents links matched their headings, and clicking and reloading a section link stayed on the same article. Real prose and the bibliography remained present. The same session verified the cover on the linked pilot recommendation and the placeholder response for a post without a featured image. The 133 isolated PHP tests and 46 focused frontend tests passed. The browser receipt is in `.local/wordpress-import/sapiba-article-presentation-2026-11-21/browser-verification.json`.

## Article and taxonomy SEO intake

The source audit joined the exact 796 imported post IDs and 44 imported category IDs to the received exports. The post metadata contains 22 empty Yoast focus-keyword arrays, 22 empty synonym entries and 22 legacy primary-category hints. There are zero authored SEO titles, descriptions, keywords or canonical overrides. All 796 post excerpts and 44 matched category descriptions are empty. All 49 source tag descriptions are empty and none of those tags are linked to the imported posts. The local audit found one pre-existing native tag. The source receipt is `.local/wordpress-import/sapiba-seo-source-check-2026-11-21.json`.

Yoast stores term-level overrides in the `wpseo_taxonomy_meta` option by taxonomy and term ID. The received option export covers recommendations. Run the [read-only taxonomy SEO query](../../scripts/content/wordpress/taxonomy-seo-export.sql) in the source WordPress database and return the complete row as SQL or UTF-8 CSV. Match any returned category values to the 44 accepted source IDs before saving. [Yoast term storage](https://github.com/Yoast/wordpress-seo/blob/trunk/inc/options/class-wpseo-taxonomy-meta.php)

The public WordPress categories endpoint returned all 44 matching IDs with blank descriptions and no SEO payload. The Yoast REST endpoint returned 404. The public check is recorded in `.local/wordpress-import/sapiba-seo-public-check-2026-11-21.json`.

This pass made zero database writes. Catalog revision 3243 and the two queued jobs were verified in the local read-only audit.

### November 22 source collection kits

The two ZIPs are ready under `.local/wordpress-import/sapiba-source-kits-08385f2c017196aa/`. Extract `sapiba-metadata-and-contents-kit.zip` locally and use its read-only queries in the source phpMyAdmin. The kit gathers the actual post and Elementor bodies, post SEO fields, category and tag descriptions, relationships, Yoast term settings and SEO templates for the scoped collection. An optional query reads the matching Yoast indexable rows when the table exists. [Yoast indexables](https://developer.yoast.com/features/indexables/technical-specification/)

Extract `sapiba-thumbnails-kit.zip` locally and upload the ten PHP files in `upload/` to the `profile.sapiba.ir` WordPress directory. Run each helper with the private code in the adjacent `thumbnail-access.txt` and download its numbered archive. Each part copies at most 80 of the 793 exact paths and includes a report with file hashes. The kit maps source post IDs, attachment IDs and native article IDs to the archive entries. The access code expires November 24 at 23:03 Tehran time.

All six SQL files passed read-only checks with synthetic data. All ten generated helpers collected and downloaded the full 793-path synthetic set through HTTP, including 594 filenames with non-ASCII characters. Verified ZIP hashes are in the private `verification.json`. Collect the source results before preparing local media intake. [Reproducible kit builder](../../scripts/content/wordpress/prepare-sapiba-source-kits.mjs)

### November 22 metadata intake

The six numbered SQL files in the workspace root were parsed as data. They contain all 796 accepted posts, 4,046 allowlisted post metadata rows, 44 categories, 49 source tags and 905 category links. The article modification timestamps, metadata values and link sets match the recorded source evidence. All eight fields from the new post query for each of the 11 pilot articles match the accepted plan. The retained receipts were sufficient to verify this scope.

The option export contains `wpseo_titles` with shared title templates and blank description templates for posts, categories and tags. It has zero `wpseo_taxonomy_meta` rows. All 20 Yoast indexable rows returned for the scope are posts with empty SEO fields. The result has zero authored post or term SEO values to import, zero excerpts and zero category or tag descriptions. The intake made zero database writes. The file hashes and counts are recorded in `.local/wordpress-import/sapiba-metadata-intake-2026-11-22/receipt.json`.

### Development SEO update

On November 22, the operator delegated startup and direct application. The existing local backend, MySQL and Redis were started and the panel served normally. The [SEO writer](../../scripts/content/wordpress/apply-sapiba-seo.php) filled the blank Farsi SEO titles with the existing titles and labels. Article descriptions use sentences from the published bodies, with title-based copy where an introductory sentence does not fit. Category descriptions in the SEO fields use their existing Farsi labels.

The native writer published all 796 updated articles and saved current taxonomy versions for 44 categories. Each post retained its exact article content and category identities. Metadata-only publications kept the accepted bodies and restored their original import holds within the transaction. The 11 linked articles and their nine rule references were updated together. The rule criteria, article identities and priorities match the prior receipt.

Verification found zero pending SEO changes, 798 published articles and nine current rules at catalog revision 6471. A synthetic patient still matched its article, and the article detail retained its source cover and legacy contents cleanup. The two-job fingerprint matched. Before the writes, `rollback-before-seo-20261122-111516-a58b52a2.json` captured the previous article and term pointers and the nine rule records. That receipt and `seo-live-verification.json` are in `.local/wordpress-import/sapiba-metadata-intake-2026-11-22/`.

The signed-in root-admin browser verified that the Farsi SEO Title and SEO Description match the saved values in both the article editor and the category editor on the running panel. The receipt is `seo-browser-verification.json` in the same private folder.

### Local thumbnail delivery

November 22, 2026, Asia/Tehran. The ten returned archives were matched to the kit by manifest and collector hash. All 793 requested paths were exact matches, including 563 JPEG, three PNG and 227 WebP originals. The [archive verifier](../../scripts/content/wordpress/verify-sapiba-thumbnail-archives.php) checked each entry against its SHA-256, dimensions and raster type before staging. The root ZIPs remain the archive originals.

The [installer](../../scripts/content/wordpress/install-sapiba-thumbnails.mjs) decoded each file with external browser requests blocked. It re-encoded the covers as JPEGs with a maximum 1,600-pixel edge and installed the complete index under `storage/app/private/sapiba-thumbnails/`. The local patient reader uses the existing authenticated, published-version media route. A native thumbnail takes precedence when present. First-party cover requests preserve the referrer needed to recognize the login, and external fallbacks suppress it.

All 793 local files passed hash and dimension checks. Native reads covered all three source formats, media access controls, library cards and recommendation cards. The catalog revision is 6471 with nine current rules and the same two-job fingerprint. The development panel is healthy at `ad71b51e`. Keep `checkupino-admin:seo-dev-2026-11-22` as the prior image. Intake, installation and live read receipts are under `.local/wordpress-import/sapiba-thumbnails-intake-2026-11-22/`.

The signed-in browser decoded a local cover in the English desktop and Farsi mobile layouts. It confirmed local library covers and suggestion card media while blocking external requests, with zero requests to Sapiba. Logout restored guest denial. The 41 focused frontend tests passed. See `browser-verification.json` in the same intake folder.

The shared blog card cover now applies `w-100`. The earlier dashboard carousel rendered an 874 px cover in a 203 px card on desktop and a 308 px card on mobile. Panel `c46afe04` passed signed-in width checks for dashboard and library cards, article detail covers, related thumbnails, and synthetic full-width, side-aligned, and inline body images in English at 1440 px and Farsi at 390 px. The 23 focused frontend tests passed. The before and after measurements are in `.local/wordpress-import/sapiba-article-cover-width-2026-11-22/`.
