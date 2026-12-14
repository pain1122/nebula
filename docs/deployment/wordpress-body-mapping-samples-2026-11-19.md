# WordPress builder, paragraph and link mapping

November 19, 2026, Asia/Tehran. The source-only mapping `sapiba-article-body-samples-2026-11-19.1` covers six real posts selected in the [corpus review](wordpress-corpus-patterns-2026-11-19.md). All six are outside the fixed pilot and the title-review set. The ordinary preparation check used the Farsi translation slot for these samples. Language decisions for the wider corpus remain open.

| Source ID | Evidence | Ordinary prepared body, UTF-16 units |
| --- | --- | ---: |
| 20951 | All 33 mapped Elementor fields appear in the SQL body in widget and repeater order. The candidate uses the SQL body once. | 14,327 |
| 22519 | Three bare `#` placeholders and two anchors without destinations become inert text. All 18 actual link destinations and their order survive ordinary preparation. | 77,466 |
| 22748 | The SQL body is empty. The selected builder row supplies 41 nonempty article fields in stored document order. | 52,134 |
| 24535 | Five blank-line-separated text sections become five paragraphs, with the source text checked in each paragraph. | 392 |
| 26514 | All 23 mapped Elementor fields, including the accordion labels and panels, appear in the SQL body in order. The candidate uses the SQL body once. | 11,717 |
| 29446 | Three blank-line-separated text sections become three paragraphs, with the source text checked in each paragraph. | 265 |

For 22748, the ordered evidence covers nine tab titles and panels, three animated-card titles and descriptions, six slide titles and descriptions, two standalone headings, and three text-editor fields that contain legacy slider tokens. It matches an independently extracted digest of 38,949 UTF-16 units of visible source text after whitespace removal. Array order is preserved across sections, widgets, tabs and slides, including repeated text. The preview uses ordinary headings and paragraphs for the recognized text. It retains 13 deferred inline image occurrences, three widget image references and 16 control-label settings as private evidence.

The final Elementor carousel is a separate legacy content query. Its stored settings select term `938`, which has no matching ID in the received article terms. The settings establish the query shape. The rendered result set is unavailable in the export. The text preview retains the adjacent authored heading and records the carousel separately, with a review hold. For recommendation purposes, Checkupino uses the existing rule system and its exact local article versions. The carousel and its term filter supply no rule or recommendation targets. All six samples have zero pointers in the received shared ACF lists.

The paragraph rule applies to plain HTML text separated by blank lines. Existing structured HTML continues through the ordinary text allowlist. Named in-document fragments remain in evidence with a navigation hold because this reader strips source IDs. This is separate from bare `#` placeholders. Existing media, unresolved builder controls, shortcodes and clinical holds carry forward. Thumbnails remain deferred separately.

## Verification

Seven focused tests cover paragraph boundaries, link preservation and refusal, repeat ordering, private media/query provenance and malformed builder data. All six real candidates pass ordinary ArticleContent preparation, sanitizer stability, matching title, ordered text, heading/list/paragraph and link checks, and matching stored-read hashes. The PHP harness runs as UID33 in the existing app with Composer autoload and the pure article services. The proof has no Laravel bootstrap or database writes.

The [bounded verifier](../../scripts/content/wordpress/verify-body-mapping.mjs) binds the accepted pilot and corpus evidence, rereads two SQL results as literals and writes a fresh private result. It uses the already running app and existing dependencies. The result is `.local/wordpress-import/body-mapping-samples-2026-11-19/verification.json`. The pilot comparison and its accepted `plan-v3` and `verification-v1` remain the regression anchor. The [draft-persistence proposal](wordpress-draft-persistence-proposal-2026-11-19.md) applies to that fixed pilot.

```powershell
node --test scripts/content/wordpress/article-body-mapping.test.mjs
node --max-old-space-size=256 scripts/content/wordpress/verify-body-mapping.mjs .local/wordpress-import/body-mapping-samples-repeat
```
