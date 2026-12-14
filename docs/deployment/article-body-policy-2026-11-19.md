# Ordinary article body and full Preview source acceptance

## November 20 capacity increase

The user raised the article body ceiling to 500,000 UTF-16 units per language. Laravel and Velzon now pair that with 2,000,000 UTF-8 bytes per language and an 8 MiB envelope for article draft requests and stored translations. The rendered allowances remain 8,192 units and 32,768 bytes above the body limits. The local Nginx and PHP request limits are 12 MiB, and the current MySQL packet limit is 64 MiB.

The isolated Laravel gate passed 133 tests and 1,028 assertions. It round-tripped a bilingual draft with both bodies at exactly 500,000 units, preserved its full stored text under lower write limits, and rejected an 8 MiB plus one-byte request. The focused Velzon gate passed 121 tests, including the full Farsi Preview at the new bound and all eleven private specimens. TypeScript and scoped formatting passed. The six existing live Sapiba drafts still match their stored hashes and publication holds, at catalog revision 23.

The mounted Laravel source advertises the new limits and reads a full 500,000-unit body. The matching PHP and panel pair is archived and verified. The operator activated it and the served editor entry and limit-bearing asset match the retained image. The previously archived 250,000-unit pair remains suitable for rollback of the fixed pilot and other versions within its limits. Use the expanded reader when recovering versions above that ceiling. [Reader and activation receipts](wordpress-pilot-reader-retention-2026-11-20.md)

## November 19 baseline

November19,2026, Asia/Tehran. The user authorized the concrete source-only body/Preview work packet. The five size blockers are resolved in the ordinary article pipeline: all11 curated bodies now pass ArticleContent preparation and stored-read normalization, and preserve their text through the actual admin Preview component and patient/reviewer client readers. No imported draft or deployed panel acceptance is claimed.

## Contract and implementation

| Representation | Bound |
| --- | --- |
| Submitted and sanitized/stored body, per language |250,000 UTF16 units and1,000,000 UTF8 bytes, checked before and after sanitization|
| Draft request JSON and stored translations JSON |4MiB; the500,000-byte decoder limit for unrelated snapshots remains unchanged|
| Rendered body after authorized image-URL rewriting |258,192 UTF16 units and1,032,768 UTF8 bytes; finite allowance for up to30 existing inline references|
| Questionnaire/report and other article fields |Existing limits retained; no media-format/reference-count expansion|

The values were chosen and recorded before implementation from the measured11-body sample, whose longest converted body is153,674 UTF16 units/266,671 UTF8 bytes. Its largest inline count is22, within the existing30-reference ceiling. This does not admit those images or accept every record in the full WordPress corpus.

[ArticleBodyPolicy](../../app/Services/Content/ArticleBodyPolicy.php) owns backend limits and separates write admission from the retained stored-read ceiling. ArticleContent validates both raw and sanitized bodies. Its existing constructor injection signature is retained; article sanitization now uses the dedicated ArticleRichText path, including text-only schemas1/2. QuestionnaireRichTextSanitizer stays unchanged, so its smaller cutoff cannot truncate new article bodies and is not widened for questionnaires.

ArticleSnapshots permits the larger JSON envelope only for translations and uses explicit read mode. The existing-media `stored` flag in draft preparation remains distinct from read mode and cannot bypass reduced write limits. ArticleDraftWrite advertises the actual body/JSON limits and enforces4MiB before processing the raw request. Metadata, role, revision, ownership, audit and publication rules are unchanged. Patient DOM output remains bounded after URL rewriting.

The paired [client policy](../../frontend/src/modules/checkupino/content/bodyPolicy.ts) measures UTF16/UTF8 and rejects lone surrogates/control bytes before inert parsing. The staff version schema, CKEditor sanitizer, existing full Preview, patient detail parser/renderer and reviewer parser/renderer now use the corresponding bounds. Legacy text-only Preview no longer falls back to the questionnaire renderer. The editor respects fresh server write limits, falls back conservatively to20,000/80,000/1MiB when old contexts omit them, and rechecks fresh limits and total JSON bytes before dispatch. Styling, routes, dialogs, language tabs and thumbnails are unchanged.

Changed backend files: `ArticleBodyPolicy.php`, `ArticleContent.php`, `ArticleRichText.php`, `ArticleSnapshots.php`, `ArticleDraftWrite.php`, `PatientArticleRead.php` and the WordPressTextPreview size-status helper. Changed client files: `content/bodyPolicy.ts`, `content/articleRichHtml.ts`, `content/api.ts`, `patientArticles/api.ts`, `recommendations/api.ts`, `ArticleEditor.tsx` and `Shared.tsx`. Existing dirty bookmark and other panel work is preserved.

## Verification

- [Isolated backend runner](../../scripts/content/test-body-policy.ps1): **133 tests/1,026 assertions** pass. These cover exact/one-over UTF16 and JSON bounds, independent UTF8 write limits, invalid Unicode, sanitization expansion, long text with/without an owned image reference, existing draft/history/readers, unchanged older versions and lower-write stored reads. A bilingual draft request exceeds the old1MiB envelope; its stored translation JSON exceeds500KB and round-trips through ordinary HTTP writers/readers in the isolated fixture. A4MiB+1 valid-JSON request changes no rows; the exact4MiB request succeeds.
- Focused frontend gate: **120 tests in five files** pass with the explicit specimen package. It includes all11 actual ordinary-backend outputs through the staff version parser, retained Preview component, patient parser/renderer and reviewer renderer. Long Farsi text and whole-language fallback/RTL are preserved. The real editor Preview dialog opens/closes an unsaved long draft without a write. A fresh reduced server write limit prevents dispatch. Existing media, XSS, authority and recommendation tests pass.
- TypeScript, the repository's modules/tests lint scope, Prettier, eleven-file PHP Pint, PowerShell5.1 runner parsing and `git diff --check` pass. No CI/lint rule was changed. Normal frontend runs do not read private source data; the explicit specimen check is skipped unless `CHECKUPINO_ARTICLE_BODY_SPECIMENS` names the locally produced package.
- Pure actual-source measurement passes11 ordinary preparations,11 stable stored-read hashes and11 non-whitespace text-retention checks. It does not bootstrap Laravel or connect to a database. Unsupported WordPress shortcodes remain inert text, not converted or executable widgets.
- A separate comparison with the trusted previous repository ArticleContent/ArticleRichText code passes28 schema1/2/3 cases, including Farsi, entities, the old exact emoji boundary, active-markup removal and an owned inline-image manifest: prepared values and content hashes remain identical. Only these project baseline classes were executed; incoming WordPress PHP was not executed.

The backend runner mounts explicit source directories/files, excluding project.env, live storage, raw exports and old caches. It uses pinned18eb9257, UID33, network none, read-only source/root,512MiB/no extra swap and temporary SQLite memory/storage/cache. The ordinary-source probe mounts only app/vendor, its normalized text input and a new private output folder, with256MiB and no database/bootstrap. No build/pull/Compose, worker, scanner/parser startup, existing queue or live database is involved.

Initial test failures were fixture issues: a previous20,001-character rejection expectation and a bilingual example just below500KB were updated; the Preview assertion was narrowed to the full body rather than the following SEO section. Final checks pass. Historical private-preview receipts remain unchanged; their old five-size-blocker status is superseded by this source gate.

Private evidence is in `.local/wordpress-import/article-body-policy-2026-11-19/`: normalized `input.json`, `ordinary-contract.php`, `ordinary-contract.json`, `text-retention.json`, `baseline-compatibility.json`, the trusted baseline classes/commit and the final source/evidence `closeout.json`. The repeatable frontend command is `CHECKUPINO_ARTICLE_BODY_SPECIMENS=<absolute ordinary-contract.json>` with Vitest's `ArticleBodyPolicy`, `Articles`, `ArticleMedia`, `PatientArticles` and `Recommendations` test files; use a temporary process variable and clear it afterward. Raw source and evidence remain excluded from Git/build contexts.

## Rollback and remaining gates

Lowering the write policy to20,000 units/80,000 bytes leaves both new long and old immutable versions readable with the compatible readers; the existing-media flag does not evade that reduction. This is a source compatibility proof. Before any long live write, deployment must retain a rollback candidate containing these readers and update corresponding clients together. Pre-change binaries with20,000/500KB guards are not compatible rollback targets for newly stored long content. No rollback image was built or selected in this slice.

The work remains source-only: no original-app migration/import/save/publication, feature flag/key change, backend recovery or static-admin deployment. Native MySQL long-body and deployed EN/Farsi Preview acceptance are not established by these isolated tests. Thumbnails/media admission remain deferred. Missing recommendation freshness, unsupported pregnancy and source shortcode conversion remain explicit; no clinical activation is implied.

Next is the pure versioned WordPress content/term/language/SEO/shortcode conversion and source-identity/conflict plan, using the received exports and this ordinary body contract. Prepare the exact persistence/run/checkpoint/actor/publication/rollback package afterward, then separately authorize a small draft apply and inspect it in the served Preview dialog before publication.
