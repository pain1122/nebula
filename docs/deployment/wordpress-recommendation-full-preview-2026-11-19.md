# Recommendation mapping and full article preview

## November 20 signed-in Preview

The ordinary **Edit draft** and **Preview draft** flow passed against the real imported drafts on panel image `0bf2ac81` and entry asset `index-CtYlzsh4.js`. The browser opened the English content tab first and confirmed whole-article Farsi fallback, RTL rendering, exact titles, and the same visible text and block order as the stored drafts. The link check compared destinations, labels and order. Both drafts stayed subject to the native publication hold.

| WordPress post | Panel language and viewport | Stored body length | Ordered blocks | Links |
| --- | --- | ---: | ---: | ---: |
| 24288 | Farsi, 1440 px | 153,892 UTF-16 units | 578 | 0 |
| 22832 | English, 390 px | 71,986 UTF-16 units | 79 | 21 |

The existing synthetic admin signed in and signed out. The article catalog and queue fingerprints matched before and after. The private `sapiba-served-preview-1795195502606/acceptance.json` receipt has SHA-256 `c9c970f96e5f96a39395ca11381876709c89ec6dc7720ee79c3578ff0b04ede4`. The read-only catalog check also matched all 15 pilot receipt entries and read all 11 Farsi drafts.

## Next Sapiba drafts

The operator subsequently accepted the previews and approved the [Farsi bulk import](wordpress-sapiba-bulk-2026-11-20.md). The prepared bulk package includes the six verified draft specimens below.

The next review binds six verified Farsi bodies to the five exact SQL exports, 41 selected source metadata rows, taxonomy relationships and the current catalog. The six source modification times are valid. The title and body pairs pass ordinary preparation and the stored reader. The exports supply empty excerpts and no explicit Yoast title, description or canonical values for these six. Preserve the original metadata as provenance. The received shared ACF lists reference none of these posts. Per-user and hospital assignments have no matching row data in the export.

| WordPress post | Content evidence | Required category |
| --- | --- | --- |
| 20951 | SQL body matches the paired Elementor text | Reuse source category 6 |
| 22519 | Full SQL body and 18 real links, with placeholder labels preserved | Reuse source category 6 |
| 22748 | 41 ordered text fields from the builder | Reuse source category 6 |
| 24535 | Five paragraphs from source text | Reuse source category 6 |
| 26514 | SQL body matches the paired Elementor text | New source category 18 |
| 29446 | Three paragraphs from source text | New source categories 26 and 30, with 26 as the parent of 30 |

Start with 20951, 22519, 22748 and 24535. Each can use the verified native category 6 version 1. The existing writer only selects the fixed pilot IDs and resolves category items committed within its package. A follow-up slice needs to admit these four exact sources and verify the existing category binding by its native version and state hash. All four are held drafts. For 22748 the legacy carousel stays in evidence under its query hold. The final two drafts involve new category records and stay separate.

The private `sapiba-six-draft-review-1795198492587/review.json` contains the full draft inputs, holds, source term identities and exact body hashes. Its SHA-256 is `b9c158696b7f6b15b0db0c7cdb77cd784fb2e0d251a8e61c13b1f37397769269`. The catalog fingerprint is from revision 30. Source review recorded zero live writes.

## November 20 native draft mapping

The verified Sapiba pilot has 11 native drafts and four categories at revision 30. The private `.local/wordpress-import/sapiba-live-1795186773292/pilot-import-verified.json` joins each ACF article reference to its exact Checkupino article ID, version ID, version number and content hash. The live draft bodies pass the ordinary snapshot reader and retain the source publication holds. [Live import checkpoint](wordpress-pilot-persistence-source-2026-11-20.md#sapiba-article-import)

Both gender rule definitions pass the native parser. Six filters still require explicit freshness policy. Pregnancy requires a supported native fact and clinical review. Alcohol and hereditary lists are empty. The receipt is review evidence. Checkupino requires published target articles before saving recommendation rules, and both recommendation flags are off.

Later November19: the [ordinary article body/Preview source gate](article-body-policy-2026-11-19.md) is now accepted: PHP133/1,026 and frontend120, including all11 actual bodies through ordinary content/stored reads and staff/patient/reviewer clients. The five size blockers described below are historical and resolved in source. No live import or served-panel acceptance occurred. Current next work is pure versioned conversion and identity/conflict planning; thumbnails stay deferred. Original private receipts/HTML remain historical and are not overwritten.

November19,2026, Asia/Tehran. User reprioritized recommendation correctness and clarified that content preview means the **full article before publishing**. Thumbnails and dashboard excerpt changes are outside this slice. The received images remain private and unadmitted; their scanner/storage work does not block text/rule checks.

## Delivered source and review artifact

- [WordPressArticleRecommendationMap](../../app/Services/Content/Import/WordPressArticleRecommendationMap.php) maps a complete normalized snapshot of the eleven known source article repeaters into versioned candidate definitions or explicit unresolved states. It validates bounded typed source IDs, duplicate pointers, complete/known list keys and explicit freshness. It neither reads patient records nor persists/activates rules.
- [WordPressTextPreview](../../app/Services/Content/Import/WordPressTextPreview.php) produces a sanitized full-text review, with250,000 UTF16-unit/1,000,000 UTF8-byte input **and output** bounds. It strips active content and unadmitted media, retains actual source language and identifies whether current ordinary editor/writer bounds would accept the result. The larger preview limit does not widen existing authoring/readers or authorize storing oversized content.
- [CLI dry-run](../../scripts/content/wordpress/preview-rules-and-content.php) uses the actual existing RuleCondition/RulePredicateEvaluator and explicit invented software scenarios. [Offline renderer](../../scripts/content/wordpress/render-private-preview.mjs) creates a private full-article review page with title selection, full text, mapping states and scenario filtering. No application route/dependency/UI design or source-site code execution is added.

Open the generated `.local/wordpress-import/recommendation-full-preview-2026-11-19/full-article-review-responsive.html` locally. All11 full articles are available; choose a synthetic case to inspect its selected titles/reasons, then open an article. This is a private review artifact, not served-panel acceptance or an imported/published article. WordPress slider/flipbook shortcodes remain visible inert text with explicit warnings; their conversion remains open. Images/thumbnail work is deliberately absent.

## Source rule semantics and unresolved cases

| Source list | Target condition | Current mapping state |
| --- | --- | --- |
|blood_pressure|conditions contains condition.hypertension|Needs explicit freshness|
|diabetes|conditions contains condition.diabetes|Needs explicit freshness|
|blood_fat|conditions contains condition.hyperlipidemia|Needs explicit freshness|
|addiction|smoking=yes|Needs explicit freshness|
|physical_activity|low_activity=yes, with no inversion|Needs explicit freshness|
|stress|stress=yes|Needs explicit freshness|
|sex_men / sex_women|gender=male / female|Candidate definitions; no clinical activation|
|pregnancy|Unsupported patient fact|Preserved source target24288; no substitute condition or automatic match|
|alcohol / hereditary|alcohol=yes / family_history=yes|Empty source lists; no invented targets|

The snapshot has nine populated lists/eleven article targets. Eight populated lists can map to existing fields and cover ten targets; pregnancy remains explicitly unresolved. Six populated condition/lifestyle lists lack an upstream freshness policy. The dry-run supplies30days **only for invented software examples**, including gender in those examples; it is not an approved clinical default. The original no-policy plan retains missing-freshness states. Every output plan has `activation_eligible=false`.

Lists combine independently by union of article identities; they are not combined into an accidental all-conditions rule. Reasons from multiple matching lists remain distinct while article selection deduplicates. Unknown/declined/missing/stale facts do not become truthy positive conditions; this deliberately preserves the existing new-platform safeguards rather than copying the source truthiness defect. No source criteria, diagnoses, cutoff or clinical reviewer approval are fabricated.

Eight exact actual-source target scenarios pass through the current evaluator: female/no conditions; female/diabetes; male/low activity; all-positive female/male; missing; unknown; and stale. Missing/unknown/stale examples select zero articles; pregnancy never enters a selected set. Separate unit cases cover each of ten supported list mappings across positive/negative/unknown/declined/missing/stale values. This slice concerns article option lists; it does not accept conversion of the137 screening predicates or import legacy patient assignments.

## Full text and verification

All11 curated Farsi article previews preserve their converted non-whitespace visible text after the real sanitizer; no body is truncated, split or silently translated. Six fit the current ordinary writer bounds. Articles20295,20743,22204,22832 and24288 still require paired larger writer/sanitizer/frontend/reader limits before persistence or ordinary-panel preview. Current legacy20,000-unit/80,000-byte article limits and questionnaire sanitization remain unchanged. The private preview utility is not a bypass into article writers.

Focused PHP validation passes **95 tests/261 assertions**: new mapping/preview tests plus the existing pure predicate suite. Scoped Pint passes all five new PHP files. These gates use pinned image18eb9257, UID33, network none, read-only application/vendor/test inputs and bounded tmpfs without project.env/config/storage/Laravel bootstrap, database, scanner, worker or source-host access. An initial test-helper name conflicted with PHPUnit's final `groups()` method; it was renamed before the successful run. Existing accepted MySQL writers were not replayed.

Native Chrome checks pass at1440px and390px on the offline artifact: all11 article entries, native opening of the long pregnancy text (over100,000 visible UTF16 units), RTL body, exact diabetes-case selection, empty unknown-case selection, no horizontal overflow, no images and zero external page requests. This establishes the generated review artifact only; the existing Velzon Preview dialog still needs the upcoming larger-body integration and served acceptance.

Private evidence includes `input.json`, `result.json`, `semantic-checks.json`, `browser-acceptance.json`, the generated HTML and `closeout.json` in the same ignored folder. Source exports/theme/patient data remain private; no data reset, migration, application flag, build/deployment, job, reviewer grant, bookmark or publication was changed.

## Next sequence

1. Keep thumbnails deferred. Implement the source-only ordinary full-body/preview contract below; retain missing-freshness and pregnancy holds without blocking text work. Actual clinical decisions/activation remain section5.
2. Finish the versioned content/source-ID/term/language/SEO/shortcode conversion and pure repeat/conflict planning; then prepare the exact persistence/run/checkpoint/actor/publication/rollback package and obtain any genuinely missing schema/apply approval.
3. Accept a small representative imported draft in the existing full-article Preview dialog before publication, then the separately authorized patient/recommendation acceptance and bulk/sync gates. Asset admission and thumbnails are separate follow-ups, not prerequisites for text-only matching/preview verification.

Personal matching/clinical activation and the final integrated rehearsal remain required and incomplete in CURRENT_TASK5/6.

## Next executable slice

This retained work packet is now complete in source; see the acceptance report above. It added no schema, dependency, URL, service activation or original-app save. The original file/pass contract below records what was verified; source-identity conversion and separately scoped imported-draft served acceptance remain next.

| Work | Files to inspect/change as required | Pass condition |
| --- | --- | --- |
| Backend article text policy and safe sanitization | `app/Services/Content/ArticleContent.php`, `ArticleRichText.php`, `ArticleSnapshots.php`; a small shared article-only policy if needed | State one explicit UTF16/UTF8 input/output policy; all11 converted bodies pass; oversized input/output is refused rather than truncated. Existing questionnaire bounds remain unchanged. |
| Editor, full Preview and client readers | `frontend/src/modules/checkupino/content/api.ts`, `content/articleRichHtml.ts`, `patientArticles/api.ts`, `recommendations/api.ts`; `frontend/src/pages/Administration/content/ArticleEditor.tsx`, `ArticleRichTextEditor.tsx`, `Shared.tsx` | The same accepted long body survives client parsing, editor initialization, sanitization and full Preview; real EN/Farsi fallback/direction remains correct, and invalid/unowned active/media content remains refused. Preserve the existing Velzon controls. |
| Stored versions and other readers | `app/Services/Content/PatientArticleRead.php`, `ArticleAdministrationRead.php`, `ArticleSnapshots.php`; `app/Services/Recommendations/RecommendationTargetPreview.php`; affected frontend readers | Verify old versions and new long versions against the retained read contract. A reduced-write-limit/rollback policy must not strand already stored long content. No long version may be written until this check passes. |
| Focused verification | Relevant Content unit tests and `frontend/src/test/Articles.test.tsx`, `ArticleMedia.test.tsx`, `PatientArticles.test.tsx`, `Recommendations.test.tsx`; targeted type/style checks | Exercise exact-limit/one-over input and expansion, long Farsi/mixed-Unicode preservation, XSS/refusal, history compatibility and actual Preview component behavior. Run only affected suites; no accepted MySQL writer replay. |

Before coding, record the precise bound values and any existing per-reader/media count that still prevents these real bodies; avoid widening unrelated fields or declaring missing inline-media admission solved. Thumbnail scope stays deferred. Source gate completion leads to the pure conversion/identity planner; live draft acceptance requires the separately prepared import foundation/apply scope. Missing freshness is carried forward as an explicit unresolved source/clinical policy rather than supplied from the test-only30-day example.
