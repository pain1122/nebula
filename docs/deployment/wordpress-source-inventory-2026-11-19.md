# WordPress source inventory

Later November19: the five filtered content exports have arrived and reconcile; the old sixth/media query was too heavy and is superseded. Follow [content intake and lighter media selections](wordpress-content-intake-2026-11-19.md). Do not repeat the historical six-query instructions below.

November19,2026, Asia/Tehran. The user supplied four phpMyAdmin query-result SQL files in the project root. This report records data-only inspection and prepares the next SELECT exports; no source SQL/PHP was executed, restored or imported into any database. Application schema, content, credentials, flags, workers and runtime are unchanged.

## Received and verified

All four originals remain in place and have exact root-path Git exclusions. Private decoding helpers/normalized data stay under ignored `.local/wordpress-import/`. No broad `*.sql` exclusion was added; checked-in selection scripts remain versionable.

| Source file | Bytes | Parsed result rows | SHA256 |
| --- | --- | --- | --- |
| Post types and publication statuses.sql |3373|18|`bc6336d3c60b240ae536f21b61b6f3010efbbdb68b580ddc2f7dc83d09683a22`|
| Available taxonomies.sql |1969|3|`92feaf64ee08848c70a7c9728731d17193ede2d2c2182306700e9337d2c300e2`|
| ACF field definitions and settings.sql |64072|122|`302792a52e9ec072b7c71bb25b078396e67cc63fd2cc614c0a610af3f87672f9`|
| Blog metadata field names and usage counts.sql |3623|64|`e2daa4178e378e880a14893d182e3617920391d7b6999612af218a38e4062f47`|

The exports include original-table CREATE/ALTER statements around aggregate/projected INSERT results. Those INSERT columns do not constitute a restorable copy of the original table. Only literal tuple data was read; DDL/SET/transaction statements were ignored and never executed. Safe bounded scalar/array decoding handled the ACF settings using UTF8 byte lengths, without PHP unserialize/object construction. Synthetic quote/Unicode/null/false and malformed/object/reference/nonliteral rejection checks passed before decoding the real122 definitions. This is private inventory tooling, not an accepted generic dump parser or production importer.

Private normalized receipt: `.local/wordpress-import/inventory-2026-11-19-1795079345088.json`. It binds source fingerprints and parsed inventory/definitions. Do not overwrite it or commit source data. Next content exports can exceed the small inventory reader's1MiB cap and need their own bounded/streaming intake; do not relax the cap to reuse this helper blindly.

## Actual counts and scope

| Source entity | Count/status |
| --- | --- |
| Blog posts |4313 publish,1 draft,2 future|
| Screening definitions |137 publish|
| Attachments |5811 inherit; this is not evidence that every attachment is editorial/public|
| Revisions |15888 inherit; exclude from the initial content package|
| ACF definitions |8 published groups and114 published fields|
| Terms |363 category,49 post_tag,2 elementor_library_type|
| Standard-post metadata |64 distinct keys in the supplied result; `_elementor_data` on796 posts and `_thumbnail_id` on793 posts, across the query's all-status scope|

The source inventory totals26,531 post-table rows. Initial content extraction selects only `publish` and empty `post_password`;4313/137 counts above do not establish that every published row is password-free. Drafts/future/private posts are outside that extraction. No language taxonomy appears in the three supplied taxonomy rows; this alone does not prove the site is monolingual. Twenty-two standard posts carry hospital-style metadata keys: inspect classification before treating every `post` as an ordinary blog article; unrelated contact/operator/price metadata is not requested.

## Recommendation structure: two distinct sources

1. **Article selections:** group24100 / `group_63b364033b84f`, theme-general-settings options page. Eleven repeaters contain an `article` child of type post_object, restricted to `post`, returning an ID. Actual stored selections have not arrived. The next query targets default ACF `options_...` counter/row/field-key names; custom storage prefixes must be reported if that query has no matching rows.
2. **Screening eligibility/content:** group26230 / `group_63e8f72c4f3e1`, post type `screenings`. Its36 fields include ranking/icons, age/weight/height bounds, gender, reported conditions/lifestyle, linked or embedded explanations/risk/frequency and educational video references. Actual values for the137 source screening records remain pending.

The article-selection repeaters are `blood_pressure`, `diabetes`, `blood_fat`, `addiction`, `alcohol`, `physical_activity`, `stress`, `hereditary`, `sex_men`, `sex_women`, `pregnancy`. Their labels establish intended topics, not the full runtime eligibility/AND/OR/default behavior. In particular, physical_activity must not be automatically inverted into low_activity based only on its name.

Relevant screening field definitions show explicit kg/cm labels, gender choices keyed0/1/2, and many radios keyed0/1/2 for no/yes/unspecified. Preserve these values and empty/unset states until actual records and matching code establish their semantics. Pregnancy has a noncanonical legacy choice key `1: ...` rather than plain numeric1; do not silently normalize it. ACF conditional_logic controls editor field visibility and is not clinical recommendation logic.

Pregnancy, unhealthy diet and sexual activity have no current approved patient-fact/evaluator contract. Keep them unresolved in conversion; do not drop them, add health inputs or widen matching under an import shortcut. Existing hypertension/diabetes/lipid, smoking/alcohol/activity/stress/family-history and gender fields are mapping candidates, not accepted criteria. Source rank codes A/B/C/D/I must not become an invented target priority/clinical rating. Freshness, numeric boundary inclusivity, empty/zero/radio2 meanings and combined/exclusion logic remain to be established. Actual clinical review/activation stays deferred CURRENT_TASK5 work.

Other groups apply to hospital/operator/theme/plan/self-care settings. Their definitions are preserved in the private snapshot; operator accounts, hospital administration, subscription prices, credentials and patient records are outside this blog import. No data from users/usermeta/security/submissions/payment tables was requested.

## Next: six filtered source exports

Run each SELECT in [content-export.sql](../../scripts/content/wordpress/content-export.sql) separately in the existing WordPress database and export the complete result as UTF8 CSV with headers or query-result SQL, optionally compressed. Keep originals unchanged under ignored `.local/wordpress-import/`. Do not rerun the four completed inventory selections.

| Result label | Requested content |
| --- | --- |
|05-public-content|Password-free published `post`/`screenings` source IDs, types, dates, titles, bodies, slugs and URLs; no password field|
|06-content-metadata|Explicit editorial/SEO/Elementor key allowlist and the observed screening ACF fields/underscore bindings; no full postmeta dump, CSS/JS caches or hospital operator/contact metadata|
|07-article-terms|Categories/tags with source IDs, hierarchy, descriptions and slugs|
|08-content-term-links|Exact category/tag bindings for eligible content|
|09-recommendation-options|Exact11 repeater-name pattern, row article pointers/counters/underscore field-key bindings, plus only siteurl/home/permalink/timezone provenance keys; no whole options table|
|10-linked-media|Metadata/path/alt for attachments parented to eligible content or explicitly referenced by thumbnails/screening icons; no whole media library, file bytes or EXIF export|

Body-only reused/unattached images or assets referenced by later parsed builder content may need a subsequent exact-ID/URL selection. Pending uploads/remote availability must remain explicit. Exporting attachment metadata does not admit bytes, add image formats, grant clinical-file access or provide fresh scanner evidence. Recommendations/options content is staging evidence, not permission to publish rules or enable matching.

The six statements are read-only and use only source tables confirmed in the supplied list. Literal IDs/fields/prefix are scoped to this source. No assistant source query, bulk import, schema proposal, content apply, background sync or WordPress write-back has occurred. Resume by fingerprinting and reconciling the six actual exports, then create the concrete mapping/dry-run with content-loss/conflict reporting. Preserve sections5/6 and other pending acceptance.

Offline verification: all six selections pass synthetic in-memory SQLite predicate checks covering published/password-free versus draft/future/private/unrelated content, explicit metadata/options allowlists, exact category/tag links, linked versus unrelated/private media and preserved noncanonical screening values. These are scope/privacy checks using synthetic rows and a local REGEXP function, not source MariaDB execution or MySQL import acceptance. Source SQL remains unexecuted; actual export counts/size/time and interpretation of real ACF values remain pending.
