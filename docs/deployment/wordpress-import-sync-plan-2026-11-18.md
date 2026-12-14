# WordPress blog import and synchronization

Latest user clarification for the next chat: the11 pilot articles are real external WordPress SQL posts used to calibrate one-to-one content/metadata/term/recommendation conversion for the remaining corpus. Test health facts and sync bindings alone are synthetic. Reuse the stable pilot proof, produce its traceability matrix and classify the already received remaining source patterns before freezing a universal persistence/apply design. The pilot's links use shared ACF options, not solely per-post metadata; unsupported or absent criteria are never guessed. [Current handoff and execution order](wordpress-import-handoff-2026-11-19.md) supersedes older next-action wording below. No bulk commitment or apply is authorized by this clarification.

Latest November19 checkpoint: the user selected an eleven-article stabilization pilot before full commitment. The [pilot milestone](wordpress-stabilization-pilot-2026-11-19.md) delivers versioned mapping, bounded conversion and actual-catalog new/no-op/update/conflict/held planning:41 focused tests,11 actual-pilot sync scenarios,11 ordinary content/stored reads, eight exact recommendation selections and6 client Preview/reader tests pass. Actual-target plan:11 articles +4 categories new, no current slug conflict; all11 keep shortcode publication holds and9 defer inline images. No import/schema/apply or clinical activation. Catalog/queue fingerprints remain2 articles/3 terms/2 jobs; backend/panel HTTP200. Next is step3: minimum persistence/run/checkpoint and writer-policy proposal, then authorized native MySQL/apply gates. Thumbnails and bulk commitment remain deferred.

The earlier [ordinary article body/Preview contract](article-body-policy-2026-11-19.md) remains accepted (PHP133/1,026, frontend120). Its five old length blockers are resolved; retain compatible long-body readers for rollback before live writes. Dated intake/next-action paragraphs below describe their historical checkpoints.

Latest November19 priority: user explicitly defers thumbnails and defines content preview as the **full article before publishing**. The [recommendation/full-preview slice](wordpress-recommendation-full-preview-2026-11-19.md) delivers a versioned pure article-list mapper and private full-text utility:95 tests/261 assertions,11 retained full-text previews, eight exact synthetic selection cases and1440/390 offline Chrome checks pass. Six populated lists still need explicit freshness; pregnancy is unsupported, not guessed. Five bodies need paired larger ordinary editor/writer/reader bounds before persistence and served Preview acceptance. Next address those source/preview contracts, then remaining content/identity/term/SEO mapping and exact persistence/apply policy. Thumbnail/media work must not block text-only rule/preview verification. Earlier receipt-status paragraphs are historical.

All SQL exports, the extracted `profile_sapiba` theme and both curated image ZIPs are received. [Image intake](wordpress-image-bundles-received-2026-11-19.md) verifies104 exact paths/hashes and98 JPEG/6 PNG decodes with coarse visual review; user reports deleting the browser helpers. No further hosting action is needed for this batch. [Static theme mapping](wordpress-theme-mapping-2026-11-19.md) identifies the real article/screening selectors and legacy defects; do not copy unknown-truthiness/fail-open behavior into active rules. Real scanning/ordinary media admission remain open before images enter the application. No source SQL/theme execution or app import/schema/clinical activation occurred; CURRENT_TASK5/6 remain deferred.

Historical November18 planning snapshot, Asia/Tehran: this priority replaced the previous next-action ordering in CURRENT_TASK. Sections5/6 were explicitly deferred and remain required. The source was unreachable then; exports/theme/curated images have since been received and verified. The latest status above supersedes that intake request; no repeat export is needed.

November19 intake update: the user has phpMyAdmin access and supplied a118-table name/size listing. The confirmed content prefix is `viqmRz74I_`; reported posts are26,531 rows/about405MiB and postmeta about0.9GiB. These are supplied panel statistics, not independently queried counts or source content. The checked-in [read-only inventory selections](../../scripts/content/wordpress/source-inventory.sql) request post-type/status counts, taxonomy counts, stored ACF definitions and standard-blog metadata-key counts, each as a complete CSV with headers. No users/options/submission/security/payment-table export is requested. Do not request the whole database or entire large metadata table before discovering the actual content types; custom types and missing file-based definitions will be addressed from these results. No source query has been executed by the assistant and no row export has been received.

## Outcome and initial direction

Bring existing posts, categories/tags, translated content where actually present, SEO and available article images into the current versioned article system. Preserve ACF recommendation data and translate only understood predicates into the existing rule format. Make repeat imports identify unchanged/new/updated/conflicting records instead of duplicating articles or overwriting local edits.

The initial assumption is one-way WordPress -> Checkupino. Confirm source-of-truth and update/publication policy with the concrete dry-run before apply. Start with manual export batches; automatic polling/webhooks, cadence and upstream write-back are not implied. Source publication status is recorded data, not authority to set local publication/review columns directly. General blog discovery stays independent of recommendation activation.

## Intake when the source becomes available

Keep exports and working data under ignored `.local/wordpress-import/`; never commit raw SQL or include it in routine logs. A full database dump may contain accounts or other private data; only content-related records belong in the normalized import package. Do not restore a WordPress dump into the Checkupino database.

Useful source material, in order:

1. Database export, preferably SQL or compressed SQL, with its original table prefix. Inspect format/version/compression, size and checksum before choosing a bounded reader. Do not execute SQL, PHP, shortcodes or serialized objects during intake. Unsupported dump statements/serialization must be reported, not guessed or evaluated. If a disposable extraction database is necessary, prepare its exact isolated lifecycle separately; no live DB/Compose authorization is inferred.
2. Content tables for the actual prefix: posts/postmeta, terms/term_taxonomy/term_relationships/termmeta. Inspect only needed site/language settings, excluding unrelated options and credentials. Detect custom post types, ACF definitions and multilingual relationships from evidence rather than assuming standard `post`/`wp_`/one-language layout.
3. ACF field-group export/`acf-json` or registered PHP field definitions if these are not fully represented in the dump. Obtain the theme/plugin recommendation code where needed to establish how stored fields become matching conditions. A field's label or ACF editor visibility rule alone does not define runtime recommendation behavior.
4. Referenced uploads when available. A database export supplies media metadata/references, not the image bytes. Missing files stay explicitly unresolved; defer remote fetching until the site is accessible and allowed origins/redirect limits are defined.

No WordPress admin password, users-table import, patient records, session transfer or credential replacement is needed for blog intake. Original author IDs are source attribution to map deliberately; they do not create privileged local accounts.

## Ordered delivery

| Step | Deliverable | Exit condition |
| --- | --- | --- |
| 1. Inventory | Source fingerprint; post/status/language/term/media counts; ACF keys/types/sample shapes; unsupported constructs | Every item counted or explicitly rejected, with no writes or raw private values in logs |
| 2. Mapping | Accepted for the eleven-article stabilization pilot; wider source remains unconverted | Explicit terms/language/SEO/shortcode mapping and unresolved recommendation/media cases; no bulk commitment |
| 3. Foundation - next | Concrete minimum source-ID bindings, import-run/item-checkpoint contract and ordinary writer/publication policy | Review the exact schema/apply proposal before implementation where approval is missing |
| 4. Converter | Pure pilot normalization/planning accepted; durable writer integration/native MySQL still open | Source replay/change/conflict/resume simulations pass; native transaction/audit/checkpoint acceptance precedes apply |
| 5. Small batch | Representative authorized content import, image resolution, staff/library/dashboard checks | Actual EN/Farsi rendering and ACF conversion examples verified; source originals recoverable |
| 6. Bulk and sync | Resumable batch apply, per-item result/reconciliation, repeat/change/conflict checks | No duplicates, silent overwrites or deletion from an incomplete snapshot; checkpoint advances only after committed work |

## Mapping and existing limits to resolve from real data

| Area | Existing target boundary | Import behavior |
| --- | --- | --- |
| Identity and links | Public ULIDs; unique English article/term slugs; bookmarks and history reference stable articles | Bind `(source instance, entity kind, source ID)` separately from slugs. Preserve original URL/slug and use an explicit collision/transliteration policy. Renaming a source post must not duplicate its local article. |
| Language and SEO | Whole complete EN/Farsi translation fallback; versioned SEO; no automatic translation | Map actual language relations and SEO plugin fields. Do not duplicate Farsi into English, infer translations by similar slugs or import a fake fallback. |
| Body | Accepted source bounds250,000 UTF16 units/1,000,000 UTF8 bytes per language;4MiB draft/translations JSON and existing article allowlist | All11 pilot bodies pass ordinary prepare/stored/client contracts. Retain loss/unsupported/embed holds; no truncation. Coordinate compatible readers and rollback before any long live write; native/served imported-draft acceptance remains separate. |
| Terms | Versioned bilingual category/tag labels; stable health catalog is separate | Preserve hierarchy/relationship IDs. Source medical names map through explicit vocabulary aliases; labels/tags alone do not become diagnoses or clinical rules. Topics stay removed. |
| Images | Current editorial admission is JPEG/PNG with real scan/parser/integrity evidence and version-bound references | Resolve featured/inline images through the existing media path. Inventory WebP/GIF/SVG/AVIF/oversize/missing files rather than widening formats or marking legacy bytes clean. No blind external hotlink replacement. |
| ACF conditions | RuleCondition supports bounded all/any/include/exclude, fixed coded fields, exact units and freshness | Read field keys/choice values and actual matching code. Distinguish unset/null/empty/false/zero/unknown; preserve repeated/nested structure, threshold inclusivity and AND/OR semantics. Missing freshness or unsupported codes must be unresolved, not invented. |
| Publication | Working/published versions and audited editorial transitions are separate | Preserve source status/timestamps as provenance. Default converted work to drafts until the explicit batch publication policy is agreed; use ordinary authorized transitions. Importing ACF does not activate recommendation flags. |

The existing evaluator covers age, male/female, height/weight/BMI, condition/allergy IDs and smoking/alcohol/activity/stress/family-history facts. It requires explicit units/freshness for applicable facts. Synthetic semantic-parity cases must compare each mapped ACF rule's positive, negative, boundary and missing-data behavior before it is considered converted. Actual clinical review and personal-rule activation remain deferred section5 work.

## Repeatability, conflicts and rollback

- Retain source payload checksum, mapping-profile version, canonical transformed hash and last accepted target revision/hash. Preserve original source values in private staging; audits contain operational metadata, not full dumps or health profiles.
- If neither source nor mapping changed, skip without creating another version/audit. Recheck the current target before commit. Local edits since last sync produce a conflict; no automatic overwrite or slug-based merge. New/changed items are applied atomically with their binding/checkpoint and version/audit effects.
- A lower source timestamp, equal timestamp with a changed hash, partial export or stale checkpoint is not sufficient authority to replace newer content. Resolve deliberately. Missing rows never imply deletion. An explicit upstream unpublish/delete event needs an agreed policy; preserve prior immutable versions and existing bookmark identities.
- Retry/resume uses committed identities and exact source/mapping bindings; it does not blindly replay ambiguous writes. Batch failures leave already committed items identifiable and untouched. Rollback uses new authorized versions/archives, not deletes or history rewrites; removal of a populated mapping table is not an operational rollback.
- Any later remote sync must bound pagination/request sizes/timeouts/retries and verify transport/auth without logging secrets. Never run a general worker, restore a source DB over the current DB or drain existing jobs to perform this slice.

## Planned file boundaries

These are candidates, not files already implemented. Final names/schema depend on the source inventory.

| Slice | New/affected files | Boundary |
| --- | --- | --- |
| Private intake | `.gitignore`, future `scripts/content/wordpress/` reader/inventory and synthetic parser tests | Read-only bounded dump/package parsing; no schema, source network or application writes |
| Pure conversion | Future `app/Services/Content/Import/WordPress*` and a versioned mapping profile | Source normalization/plan; reuse ArticleContent/ArticlePresentation/ArticleRichText validation and RuleCondition rather than changing the evaluator blindly |
| Apply/sync | Future bounded import command/service and exact additive binding/run migration, if approved | Fresh authority, existing lock order, immutable versions, atomic audit/checkpoints; no fabricated password-confirmation/session context or manual publication flags |
| Existing integrations | ArticleDraftWrite/ArticleEditorial/ArticleTaxonomyWrite/ArticleMediaLibrary and their regression tests only where a shared extension is justified | Inspect before editing; keep ordinary editor, published readers, media ownership and bookmark IDs stable |
| Patient display | Existing library/dashboard consume imported local articles and stable term IDs | No new route or dashboard rewrite expected; presentation changes need evidence from imported content |

Shared dirty files are not merge conflicts to discard. Inventory existing changes before each patch; preserve them. Historical article/recommendation source receipts remain historical when shared files change. Do not weaken admission guards or replay accepted MySQL writers to refresh an old receipt.

## Verification and resume

Test the parser only against synthetic dumps first: prefixes/escaping/Unicode/multirow inserts, supported serialized scalar/array values, malformed/oversize/object/unknown input and no execution. Test mapping/repeatability with synthetic ACF fixtures before handling real source examples. Then use a representative authorized batch and affected article/media/recommendation/bookmark regression, followed by EN/Farsi desktop/mobile reading checks. No live importer test or source conversion is accepted yet.

Current next execution is the pure versioned conversion/identity planner, followed by a concrete persistence/apply proposal. The ordinary article body/full-preview source packet is closed in the latest acceptance report; served imported-draft acceptance remains separate. All current source inputs are received. Keep missing source policy explicit; do not let deferred thumbnails or unresolved clinical activation block independent text work. Keep sections5/6 and unfinished dashboard acceptance deferred and visible.

Official references consulted November18: [WordPress post REST representation](https://developer.wordpress.org/rest-api/reference/posts/), [WordPress WXR export contents](https://wordpress.org/documentation/article/tools-export-screen/), [ACF field API visibility/schema](https://www.advancedcustomfields.com/resources/wp-rest-api-integration/), [ACF Local JSON definitions](https://www.advancedcustomfields.com/resources/local-json/) and [raw versus formatted ACF values](https://www.advancedcustomfields.com/resources/get_fields/). REST remains a future option when the source is accessible; no assumption that its ACF groups are publicly exposed.
