# WordPress pilot source-to-Checkupino comparison

November 19, 2026, Asia/Tehran. The 11 rows below are real published WordPress SQL posts. Each was joined by source ID to its accepted `plan-v3` draft and `verification-v1` ordinary ArticleContent result. The accepted closeout, handoff receipt and pilot artifacts are immutable. The [remaining-corpus review](wordpress-corpus-patterns-2026-11-19.md) uses a separate profile.

## Per-article matrix

`SQL → normalized → ordinary` gives UTF-16 body lengths at each stage. Visible text matches across all three stages after removing whitespace from the parsed text. Heading, list and paragraph counts also match for each row. `Images` counts deferred inline image nodes and `tokens` counts distinct inert shortcode tokens. Every row has a shortcode publication hold. The ACF slots are zero-based source option indexes, with the exact option and field-binding row IDs in the private matrix.

| Source ID | Body UTF-16 units, SQL → normalized → ordinary | Source and planned category ID | Selected metadata rows | Shared ACF option and slot | Deferred images / tokens | Other body findings |
| --- | ---: | --- | --- | --- | ---: | --- |
| 20295 | 59,689 → 53,283 → 53,419 | 6 | 11, base + Yoast + enclosure + two old slugs | `blood_pressure` 0, freshness hold | 14 / 7 | One stylesheet stripped |
| 20634 | 25,192 → 16,638 → 16,654 | 8 | 11, base + Yoast + enclosure + two old slugs | `diabetes` 0, freshness hold | 17 / 10 | Two stylesheets stripped |
| 20743 | 35,256 → 26,344 → 26,382 | 6 | 9, base + Yoast + enclosure | `blood_fat` 0, freshness hold | 20 / 7 | Two stylesheets stripped |
| 21162 | 21,233 → 14,321 → 14,365 | 6 | 9, base + Yoast + enclosure | `addiction` 0, freshness hold | 3 / 7 | Two stylesheets stripped |
| 21220 | 22,833 → 14,803 → 14,819 | 6 | 9, base + Yoast + enclosure | `physical_activity` 1, freshness hold | 12 / 7 | Two stylesheets stripped |
| 21323 | 10,390 → 5,964 → 5,974 | 6 | 9, base + Yoast + enclosure | `stress` 0, freshness hold | 2 / 7 | One stylesheet stripped |
| 22204 | 34,335 → 27,675 → 27,703 | 3 | 8, base + Yoast | `sex_women` 1, software candidate | 1 / 6 | Two stylesheets stripped |
| 22832 | 75,209 → 71,968 → 71,986 | 6 | 8, base + Yoast | `physical_activity` 0, freshness hold | 22 / 4 | Two anchors without destinations unwrapped. Three `#` placeholders resolve to the source root. |
| 23799 | 10,816 → 9,513 → 9,519 | 6 | 8, base + Yoast | `sex_men` 0, software candidate | 9 / 4 | Two anchors without destinations unwrapped. Three `#` placeholders resolve to the source root. |
| 23839 | 15,158 → 7,821 → 7,831 | 6 | 5, base | `sex_women` 0, software candidate | 0 / 4 | Three stylesheets stripped. An unsupported `<link>` element adds a publication hold. |
| 24288 | 162,948 → 153,674 → 153,892 | 7 | 5, base | `pregnancy` 0, unsupported clinical fact | 0 / 3 | Four stylesheets stripped and seven anchors without destinations unwrapped. |

## Field mapping and limits

| WordPress field or relationship | Checkupino representation and evidence |
| --- | --- |
| Source instance, `post` kind and post ID | Stable source key for each row. The read-only plan classifies all 11 articles and four categories as new. Local article IDs would come from the ordinary audited writer. |
| Title, slug, language | All titles match SQL and ordinary preparation exactly. All 11 source slugs pass the target slug contract and are retained. Each article has one complete `fa` translation and uses it when the English reader falls back. |
| Body HTML | Allowed headings, paragraphs, lists and emphasis carry forward. The converter removes style, flattens wrappers and keeps shortcodes inert. The ordinary sanitizer reserializes the HTML. The accepted stored-read hash matches the prepared hash for every row, with taxonomy excluded from this particular hash. It is separate from the source provenance hash and any future stored writer hash that includes taxonomy snapshots. |
| Links, styles and media | 22832 and 23799 each retain 21 anchor nodes, including the three root-resolved placeholders. This confirms that placeholder and document-fragment handling needs its own rule before further use. All 100 inline image nodes remain deferred with source references. Legacy `dflip` and `rev_slider` remain inert. Elementor layout, styles and media are still open for editorial review. |
| Excerpt, SEO and selected metadata | Each SQL excerpt and prepared summary is empty. Each target SEO field is empty. The base five rows are `_wp_page_template`, `_elementor_edit_mode`, `_elementor_data`, `_elementor_page_settings` and `_thumbnail_id`. The Yoast set is `_yoast_wpseo_focuskeywords`, `_yoast_wpseo_keywordsynonyms` and `_yoast_wpseo_primary_category`. Nine articles carry the legacy primary-category hint `938`, which matches none of their exported relationships. All 92 selected rows, including enclosures and repeated `_wp_old_slug` rows, remain in source provenance. |
| Author, source timestamps, GUID and state | Author ID, local and UTC dates, original GUID and publication state remain in the private source row. The plan uses the GMT modification clock as UTC. Its Checkupino intent is draft and the eventual ordinary writer supplies local actor attribution. |
| Taxonomy | Each article's single term relation has `term_order` 0. Source term and taxonomy IDs match on this sample. The links map to root categories 3 `heart`, 6 `healthy-lifestyle`, 7 `women` and 8 `metabolism`, with Farsi names and empty descriptions. The source metadata hint remains provenance. |
| Recommendation references | The nine populated ACF lists contribute exactly 11 pointers. Alcohol and hereditary lists are empty. Six populated lists need freshness, two gender lists are software candidates, and pregnancy remains unsupported. The accepted eight evaluator scenarios use synthetic health facts. The recommendation plan retains its activation hold. |

The review verified exact post and metadata row joins against the five fingerprinted exports. The private `pilot-comparison.json` retains the original and prepared titles and slugs, body hashes and measurements, SQL metadata row IDs, exact term relationships, option pointers and holds for each source ID. The complete body strings and metadata values remain in the accepted private plan and verification artifacts. See the [pilot source and retained Preview acceptance](wordpress-stabilization-pilot-2026-11-19.md).
