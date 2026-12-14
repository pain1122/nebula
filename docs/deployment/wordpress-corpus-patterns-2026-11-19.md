# WordPress remaining-corpus patterns and coverage

November 19, 2026, Asia/Tehran. Source-only review of the received exports, after the [eleven-article comparison](wordpress-source-comparison-2026-11-19.md). The fixed pilot remains the regression anchor. The real SQL result literals were read with the accepted bounded parser. HTML and selected Elementor data were parsed as inert data.

## Export coverage

| Cohort | Source rows | Selected metadata rows | Category and tag links | Measured content or timestamp stops |
| --- | ---: | ---: | ---: | ---: |
| Accepted pilot posts | 11 | 92 | 11 | 0 |
| Other `post` rows outside the title-review set | 2,668 | 5,751 | 2,778 | 3 |
| Existing title-review set | 1,634 | 1,506 | 1,662 | 4 |
| Screenings | 137 | 8,681 | 0 | Separate ACF-backed content type |
| Total | 4,450 | 16,030 | 4,451 | |

The remaining corpus is 4,302 `post` rows and 137 screening rows. The title-review set is the existing keyword heuristic, matched back to exact SQL IDs and titles. All rows remain in the ledger. The post-type export and review flag establish classification and review scope only.

The text preflight applies the pilot normalizer and checks nonempty converted text, visible-text retention with whitespace ignored, title and body bounds, a valid GMT modification clock and the taxonomy link cap. It finds 2,665 of 2,668 other posts and 1,630 of 1,634 title-review posts within those checks. Six posts have empty source bodies and six titles exceed the contract, with five rows in both sets. No normalized post body in the snapshot crosses 250,000 UTF-16 units or 1,000,000 UTF-8 bytes. The body with the most source UTF-16 units is 52294 at 191,155. The largest normalized body outside the pilot is 22519 at 77,586 UTF-16 units and 133,923 UTF-8 bytes. Builder rendering, link semantics, stored taxonomy and publication have separate acceptance gates.

784 other posts have Arabic-script letters in both title and visible body. Each also has Elementor data and at least one of the pilot's publication-hold signals for inline images, bracket tokens or unsupported markup. All 1,634 title-review rows and 1,884 other posts lack that two-field script signal. Script presence is a review signal, with language and editorial scope decided from the content. **Zero remaining posts meet the full simple Farsi text profile without follow-up.** This is alongside mechanical text reuse for 4,295 of the 4,302 remaining posts.

## Observed patterns and representative cases

Counts overlap across rows. Samples are source IDs. Corpus-wide measures are static, with the ordinary PHP sample described below.

| Shape | Other `post` rows | Title-review rows | Reuse and follow-up |
| --- | ---: | ---: | --- |
| Headings / lists / retained link targets | 2,523 / 1,831 / 1,858 | 1,568 / 1,382 / 1,562 | The existing allowlist is reusable for core markup. 22519 is a long-body and link exception. |
| Plain source text / unwrapped paragraph breaks | 63 / 136 | 0 / 71 | 24535 and 29446 have text and blank-line boundaries without paragraph elements. Retain the full text and compare paragraph rendering before adopting a versioned paragraph rule. |
| Elementor data / empty SQL body | 785 / 3 | 0 / 3 | Inspect the paired body and builder widgets for 20951 and 26514. For 22748 the body is empty and the builder has 12 widgets, including four text editors, two headings and tabs. Builder fallback needs explicit widget extraction and ordering. The other five empty bodies lack selected Elementor data. |
| Inline images / enclosed media metadata / thumbnail IDs | 678 / 72 / 782 | 12 / 0 / 0 | Keep inline and enclosure holds and source references. 26514 and 26603 also have unresolved builder attachment IDs from [media intake](wordpress-media-intake-complete-2026-11-19.md). Thumbnails remain deferred. |
| Bracket tokens | 166 | 10 | In the other posts, `dflip` appears in 138, `rev_slider` in 12 and `audio` in two, with overlap. The detector also catches bracketed words. Match demonstrated directives and preserve uncertain tokens for review. |
| Unsupported markup / table / iframe / button | 1,771 / 1,339 / 49 / 382 | 1,357 / 1,341 / 65 / 0 | The converter retains text where possible and flattens structure. The table and iframe rows lack the paired Arabic-script signal. 44793 and 45501 illustrate table and embed loss. 39053 illustrates a button in a Farsi body. Pair the HTML with its builder widget before assigning behavior or layout. |
| Fragment or placeholder anchors / stripped anchor destinations | 274 / 27 | 77 / 10 | 22519 includes three `#` placeholders and two anchors without destinations. Preserve labels, distinguish placeholders from document anchors and assess actual source URL targets before choosing a rewrite. |
| Nonempty excerpt / explicit Yoast SEO title, description or canonical URL | 1 / 0 | 0 / 0 | 45225 has a 249-unit plain excerpt and is outside the paired Arabic-script signal. Keep it as provenance pending editorial scope. Keep SEO empty where the export lacks explicit values. |
| Historical dates / old slugs / repeated metadata keys | 1,797 / 85 / 17 | 1,506 / 0 / 0 | Preserve rows by `meta_id`, including repeat keys. The legacy primary-category hint occurs on 13 other posts and links to none of their assigned categories. Actual taxonomy relationships remain authoritative. |

There are no observed WordPress block comments in the post bodies. The three pilot hold signals occur on 2,186 other posts and 1,369 title-review posts. These counts retain overlap with other mapping gaps and the script review signal.

The bounded Elementor probe matched all four literal `text-editor` strings in 20951 and all three literal `heading` or `text-editor` strings in 26514 against the normalized visible SQL body. Those samples support reusing body text already present. 22748 contains five nonempty literal strings in those widget types, with an empty SQL body. Tabs, interactive widgets, ordering and media still need independent checks. The same probe found five blank-line-separated text segments in 24535 and three in 29446, with zero paragraph elements after current normalization. Both results are recorded in `ordinary-sample.json`.

## Taxonomy and recommendation evidence

- **Taxonomy.** The 412 terms comprise 363 categories and 49 tags. All 4,313 posts have a category, 29 have a tag, and 94 other posts link to a child category. Eleven category definitions have a parent, with depth one in the supplied taxonomy. 56 categories have nonempty normalized descriptions. No label or description exceeds the measured bounds. The 4,451 rows have valid content and term owners and link directly to 225 distinct terms. The maximum is three links per post, within the ordinary writer cap of 30. Sample 29446 links to terms 26 and 30. Sample 45551 links a category and a tag.
- **Identity.** Applying the fixed slug syntax for comparison gives ten fallback post slugs and six fallback category slugs, with no within-source or existing-catalog candidates colliding in the fingerprinted snapshot. 39053 illustrates the post fallback. Preserve the original slug, source ID and category ancestor IDs. Taxonomy has no reliable modification clock in these results, so subsequent semantic changes retain their review hold.
- **Shared ACF lists.** All 49 option rows reconcile, including the 11 pointers to the accepted pilot IDs. The 4,302 other `post` rows have zero pointers in these specific lists. The filtered per-post metadata contains no recommendation mapping fields for them. The scope of the metadata allowlist limits this finding.
- **Other theme paths.** The private `patient_profile.php` reads a per-user `articles` assignment list and merges its IDs with the shared options for a post query. It also queries published posts by the hospital's configured `cats`, excluding the selected articles, as a separate reading section. Hospital advice and custom links are separate source fields. The inventory contains hospital-style metadata keys, but the per-user assignments and hospital configuration values and row ownership were outside the received extracts. The static paths establish mechanisms and leave article memberships unknown. See the [theme mapping](wordpress-theme-mapping-2026-11-19.md).
- **Screening references.** All 137 ordinary SQL body fields are empty. Card content comes from source ACF fields. The export has 95 description link-mode rows, two danger link-mode rows and 129 frequency link-mode rows, each with zero populated destinations in its active link mode. Two stored description URLs uniquely match the received slugs for 26514 and 26603, from screening IDs 26265 and 26286 respectively. Both are in `content` mode, where the retained source `screening-card.php` renders inline content. Preserve these as dormant educational references. The other link fields are empty. Screening eligibility, clinical evidence, pregnancy and recommendation freshness remain on their separate gates.

## Verification and next source slice

Source and evidence sanity rechecked 28 accepted code and dependency hashes, five export hashes and 11 evidence hashes. The original closeout and its subsequent handoff receipt match. Backend and panel returned HTTP 200. The UID33 read-only snapshot matched catalog revision 15, two articles, three terms and two queued jobs, including catalog and queue fingerprints.

A 12-post spot check through ordinary ArticleContent and a stored read matched source titles, normalized visible text and prepared/stored content hashes in all 12 cases. Only 11 had meaningful prepared body text. The empty result for 22748 confirms the missing builder path. The harness used the pilot's `fa` slot to exercise the content service. Editorial language remains a separate decision. The sample included long HTML, plain paragraphs, tables and iframe markup. Taxonomy, slugs and excerpts for representative cases were checked against the source separately.

The [review command](../../scripts/content/wordpress/review-corpus.mjs) reproduces the matrix, counted patterns and per-ID flag ledger in a new ignored directory. It binds input hashes, requires an unused directory, and keeps the accepted pilot untouched. The private record is `.local/wordpress-import/comparison-corpus-2026-11-19/`.

```powershell
node --max-old-space-size=512 scripts/content/wordpress/review-corpus.mjs .local/wordpress-import/comparison-corpus-repeat
```

The [subsequent mapping slice](wordpress-body-mapping-samples-2026-11-19.md) verifies the ordered static builder text for 22748, paired bodies for 20951 and 26514, paragraphs for 24535 and 29446 and inert placeholder treatment for 22519. Editorial scope for the language-review and title-review sets remains open. The [persistence proposal](wordpress-draft-persistence-proposal-2026-11-19.md) is limited to the fixed pilot.
