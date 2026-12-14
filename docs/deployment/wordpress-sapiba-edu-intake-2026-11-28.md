# Sapiba Edu source intake and patient presentation

November 28, 2026 (Asia/Tehran).

## Source evidence

The operator supplied a phpMyAdmin copy of `sapibair_edu.4BDCs_terms`. It contains 166 distinct term IDs and matches the seven requested section slugs. The phpMyAdmin view shortened 13 slugs and two names. Use the complete CSV values and join to `term_taxonomy` for each term's type and parent. Get memberships from `term_relationships` using `term_taxonomy_id`.

| Patient education section | Slug | WordPress term ID |
| --- | --- | ---: |
| Staff training | `pedu` | 125 |
| Patient follow-up | `followup` | 141 |
| Discharge education | `discharge` | 94 |
| Family health | `age-and-gender` | 89 |
| Self-care | `selfcare` | 60 |
| Human body | `human-body` | 88 |
| Health calendar | `health-calendar` | 143 |

The original Farsi labels are keyed by term ID in the source exports. The reader uses the published version's taxonomy labels.

`/list/` is a grouped directory of booklets and educational posts. Its cardiovascular group links to an existing article at `/chd-3/`. Use the directory to cross-check the source links and identify assets or entries that need their own mapping. [Edu directory](https://edu.sapiba.ir/list/) · [Linked article](https://edu.sapiba.ir/chd-3/)

All seven archive landing pages and the directory returned HTTP 200 with and without `hospital_id=26679`. Their same-site content links matched after removing that parameter from the compared URLs. This covers the public landing pages for the supplied hospital context. Use the SQL relationships to establish the full section memberships.

## Reconciled inventory

The five November 28 CSVs agree on `https://edu.sapiba.ir/`, the Asia/Tehran source timezone and 1,571 public posts. The 166 terms include 146 categories and three post tags. All 2,266 relationship rows resolve to a term. The 2,184 post relationships contain 2,182 category links and two tag links. Each post has a category. The source lists 19 public pages, including the `list` page at ID 28130 with zero classic body bytes.

| Edu section | Descendant categories | Distinct public posts | Checkupino title matches |
| --- | ---: | ---: | ---: |
| Staff training | 11 | 59 | 0 |
| Patient follow-up | 0 | 22 | 0 |
| Discharge education | 15 | 130 | 0 |
| Family health | 4 | 299 | 17 |
| Self-care | 12 | 192 | 93 |
| Human body | 20 | 830 | 69 |
| Health calendar | 12 | 19 | 0 |

The seven branches contain 1,308 distinct posts. Of those, 242 belong to multiple named sections, and 84 also belong to another root. The remaining 263 posts belong to 41 other roots, including English and Arabic category labels, hospital collections and the default category. Record their source category paths for placement review. Preserve every Edu section membership when several branches share an article.

The Arabic diabetes tag and the Farsi tag for post 46809 occur once each. The source high-blood-pressure tag has no public post links. The November 28 Checkupino catalog snapshot records one active demo tag and zero matching tag labels or slugs.

The read-only Checkupino VPS snapshot at revision 6471 contains 798 published articles. Edu has 212 posts with normalized title matches to 205 native articles. The bilingual title check adds 47 Edu candidates by comparing the leading Arabic-script phrase before a trailing Latin-script title segment. Within Edu, 30 posts form 15 groups with matching normalized titles. Each match needs a body comparison before it can share an existing article identity. One matching candidate is Diabetes, source post 20634 from the original recommendation pilot.

Eight ordinary posts have zero classic body bytes. Seven belong to Self-care. Collect builder data for these and check the directory's page template. The source also records 485 public flipbook entries and 31 public questionnaire entries. Inventory these separately from ordinary article bodies so their plugin records and media references can be mapped with the existing review holds. The private evidence folder `.local/wordpress-import/sapiba-edu-inventory-2026-11-28/` contains the five immutable source copies, the VPS title snapshot, the per-post section and title matrix, and a 261-row title-review CSV.

## Farsi article scope

The operator limited the current import to Farsi articles. The title and category comparison identifies 83 English posts and 37 Arabic posts in their respective language branches. Their IDs remain in the inventory for later work. Both revised queries select the same 1,451 remaining public post IDs for Farsi body verification. All seven section counts above still apply. The Farsi selection includes 143 posts in other Edu categories and 896 titles combining Arabic script with Latin text. The original branch and tag assignments remain available for mapping.

The title and slug scan found zero obvious promotional or publishing-test markers, malformed slugs, or visible encoding corruption in the 1,571 inventory rows. The eight empty classic bodies all fall within the Farsi selection. Check visible article and builder text for language, missing or garbled content, spam or scam promotions, and suspicious links or embeds before accepting an article. Keep flagged records in review with their source IDs and reasons. The current export covers posts. Pages, flipbooks, and questionnaires retain their separate inventory and deferred mapping.

## Farsi body review

The received `6.csv` and `7.csv` cover all 1,451 selected article IDs and 4,601 metadata rows. Each body byte count, title, slug and date matches the inventory. The live read-only comparison used the same 798 Checkupino articles and versions at revision 6471. Private evidence under `.local/wordpress-import/sapiba-edu-inventory-2026-11-28/` includes the exact CSV copies, the native snapshot, `body-screen-v1.json` and `body-triage-v1.json`.

The pinned CLD3 visible-text scan and review of exceptions found 1,436 posts with Farsi text, five more with Arabic text and ten with no readable article text. The five Arabic records join the 37 already deferred. The eight records with empty classic bodies lack Elementor data in the received export. Their public pages show short article shells, with five to nine visible words and no Elementor document for the matching post ID. The other two records contain a gallery and a video presentation. [Example source shell](https://edu.sapiba.ir/shoulder-dislocation-care/)

The automated scan found zero obvious scam, unsafe-link, or garbled-encoding markers in the supplied article text and inspected builder content. The markup audit found 924 external script tags pointing to Aparat embeds and three JSON-labeled script tags. Keep the existing media and shortcode holds. In particular, 135 Farsi flipbook posts have fewer than 80 visible words and need their booklet content reviewed. Eight articles have multiple distinct builder values.

The normalized text comparison found 125 Edu posts with exact text matches to live Checkupino. Eighty-nine matched more than one native article. Much of this overlap comes from shared booklet instructions. One repeated body belongs to separate men's and women's slider posts, whose original placements and plugin references remain distinct. Nineteen cross-catalog pairs match substantial Farsi text and visible link destinations. Another 86 Edu posts have high text overlap with a title candidate. These comparisons record source overlap. The Edu sections use their own article records.

The private `selfcare-source-preview-v2.json` records the earlier body-mapping check for Edu posts 49478, 36197 and 35402. The approved mapper and isolated native preparation and readback preserved the visible text for all three. The source evidence and publication holds remain on record.

## Tags and canonical review

| Edu tag | Published post link | Placement |
| --- | --- | --- |
| Farsi tag linked to post 46809 | Farsi post 46809 | Carry the original tag on the Edu article in Human body |
| Arabic diabetes tag | Arabic post 40233 | Defer with that article |
| Source high-blood-pressure tag | None | Retain the source term in the inventory |

The `sapiba-education` collection tag uses its Farsi display label. The seven sidebar sections and their subcategories use the Edu category hierarchy.

The private `edu-canonical-review.csv` flags the 19 strongest cross-catalog matches for a pending canonical decision. It records the Edu source ID and URL, the published Checkupino article and version, and the matching text fingerprint. Fill in the Education URL after import and choose the canonical destination after both records can be reviewed. Preserve both records through the merge. Repeated booklet text and close title matches remain in the broader body evidence.

## Taxonomy comparison

On November 29, the read-only Checkupino tree at revision 6471 contained 45 active categories. The comparison covers all 146 Edu categories and three Edu post tags. The first Farsi scope includes 116 categories. It preserves the seven menu branches and the paths of all screened Farsi articles.

| Farsi scope | Categories |
| --- | ---: |
| Exact existing definition by normalized full label path | 2 |
| New category definitions without an existing name or slug match | 86 |
| Existing name or slug under a different path | 24 |
| Matching slug path with a different label | 4 |

The exact matches for Self-care and General surgery reuse their existing definitions. Their 60 direct Farsi article links carry the existing Checkupino term IDs and versions while retaining the original Edu placement paths. The other 28 overlaps retain their Edu paths for placement review. The remaining 30 source categories are outside this Farsi scope.

The reviewed mapping carries 2,047 category links and one source tag link for the 1,436 Farsi articles. It preserves all 2,184 public source article-to-term relationships with language or body hold status where applicable. The existing taxonomy and relationship CSVs supply the source data for this step. The private `edu-taxonomy-comparison.csv` lists the term decisions, and `edu-taxonomy-review.json` holds the creation queue, comparison inputs and post assignments. These flags prepare the separate Education placements for import.

## Farsi post and taxonomy preview

On November 30, the body and taxonomy ledgers joined on WordPress post ID and term taxonomy ID. All 1,436 screened Farsi posts resolve to their 2,047 source category links and one source tag link. The existing exports supply these relationships.

The first package combines the three reviewed Self-care bodies with six source category links and three `sapiba-education` tag links. It uses six new Edu category definitions and the existing Self-care root at its recorded version. These are the direct source placements.

| Source post | Categories |
| --- | --- |
| 49478 | Self-care → `op` |
| 36197 | Self-care root and Self-care → `child-care` |
| 35402 | Self-care → `iranmehr-woman-care`, Human body → `women` and Human body → `psychology` |

The package gives each post a separate Edu draft. It carries the existing body and publication holds and the pending canonical match for 36197. The three overlapping category labels remain flagged for review in the mapping. Native taxonomy creation and article draft readback passed 106 assertions in disposable SQLite. Readback preserved the visible Farsi text and all nine term and version links. Patient reads excluded all three drafts. The private evidence is in `.local/wordpress-import/sapiba-edu-joined-preview-2026-11-30/`.

### Local preview load

The three-draft loader uses the native taxonomy and draft writers in one transaction. It retains all three publication blocks in the existing import bindings. A repeated run verifies the same article and term versions. An error after the first draft rolls back the full batch. The isolated loader and reader checks passed five tests with 185 assertions. Evidence is in `loader-acceptance.json` beside the private package.

The local preview started on November 30. The backend and existing panel login returned HTTP 200. The read-only check at catalog revision 6471 matched the pinned Self-care version and found all required slugs available for new records. See the private `local-start-preflight.json`.

Run the load from the project directory once the local app and database are running. It prompts for the local administrator's email and password in the terminal.

```powershell
docker compose -f docker-compose.yml exec --user 33:33 app php .local/wordpress-import/sapiba-edu-joined-preview-2026-11-30/load-preview.php
```

The attended load committed run `1400f288-22c7-4608-b218-bb71e5b98cab` at revision 6481. Read-only MySQL readback matched the three Farsi drafts, six source category links, three collection-tag links and all publication holds. The catalog has 798 published articles, nine recommendation rules and two queued jobs. The private `local-load-acceptance.json` identifies the three drafts and seven new terms by native ID and version for scoped rollback through the native archive and retirement actions. It also records the reused Self-care version. Signed-in admin and patient checks follow. The patient reader check uses publishable Farsi preview entries.

On December 1, a native edit restored the Farsi label of `sapiba-education` after the package-generation pipeline converted its characters to question marks. All three working drafts now point to the corrected tag version. MySQL readback at revision 6485 matched the original Farsi bodies, category versions and publication holds. The private `tag-repair-acceptance-2026-12-01.json` records the new tag and draft version IDs. Preserve the original receipts and verify generated Farsi labels as UTF-8 before the remaining import.

### Preview thumbnails and category icons

On December 1, all three preview cover files downloaded and decoded in Chrome. The received `p.csv` matches the staged images to attachments 49480, 36304 and 35403, including the fever article. The locally encoded JPEGs and their checksums are in `draft-cover-jpegs/` under `.local/wordpress-import/sapiba-edu-visual-preview-2026-12-01/`. [Self-care source](https://edu.sapiba.ir/category/selfcare/) · [Fever article](https://edu.sapiba.ir/fever-children-care/)

The five preview subcategory tiles used local copies of the original Sapiba artwork. The surgery, maternity and children tiles came from Self-care. The women and psychology tiles came from Human Body. The preview used the existing Velzon icons on the other tiles. Education article lists render native covers with the shared width-constrained component. Thirty focused frontend tests, TypeScript, lint and format checks passed at this checkpoint. [Self-care tiles](https://edu.sapiba.ir/category/selfcare/) · [Human Body tiles](https://edu.sapiba.ir/category/human-body/)

The December 1 attachment export reconciles 1,465 rows and all 1,436 screened Farsi posts against the earlier metadata. It confirms 1,391 attachment paths. Thirteen posts reference missing attachments, seven have conflicting IDs and 25 have no featured image. `attachment-export-verified.json` records the row-level matches and exceptions. [Thumbnail attachment query](../../scripts/content/wordpress/edu-thumbnail-attachments.sql)

The private `sapiba-edu-thumbnail-kit.zip` contains 18 File Manager helpers scoped to those 1,391 paths on `edu.sapiba.ir`. PHP lint, all path checks and an isolated fixture collection passed. The manifest records each expected archive and the p.csv digest. The operator returned all 18 archives and reported removing the source helpers.

All 18 archive reports match the kit. Intake verified the paths, sizes, SHA-256 digests, raster types and dimensions of 1,390 originals. All three preview covers match the originals used for the staged JPEGs. Part 01 is partial because the source file for post 22397 is missing. The original and all four sizes listed for attachment 39519 returned HTTP 404. The private `.local/wordpress-import/sapiba-edu-thumbnail-archives-2026-12-01/` directory contains the verified originals, `verified-originals.json` and the missing-file check. [Attachment record](https://edu.sapiba.ir/wp-json/wp/v2/media/39519?_fields=id,source_url,mime_type,media_details)

After the operator authorized backend startup and cover assignment on December 1, the three verified JPEGs were linked to their existing Edu drafts. The reader resolves `storage/app/private/sapiba-thumbnails/edu-index.json` through the saved Edu import bindings and serves the images on the existing authenticated cover routes. The running app read back the bytes and dimensions of each cover, the guest request returned HTTP 401, and 53 focused PHP tests with 606 assertions passed. The private `local-preview-cover-assignment.json` records the three image identities and the Edu index digest for scoped rollback. The catalog is at revision 6485 with the three publication holds and the 793-cover Profile index verified. The remaining 1,387 covers are staged by source post ID for their future Edu article records. Signed-in admin inspection and the patient preview build remain pending.

The operator opened the draft and found its cover blank. The served panel image `78b9b5ec` predates the imported-cover renderer. The signed-in detail and editor context returned HTTP 200, and the request log shows zero cover requests from that panel. The current source passed 68 admin and Education UI tests and TypeScript, including imported covers in the list, detail and editor. The existing admin-only build targets `checkupino-admin:local` on port 3000 with backend `http://localhost:8080`. The operator confirmed the source cover for post 22397 is unavailable. [Admin-only build](../ai-context/modules/admin-panel.md#taxonomy-and-translation-editor)

### Imported category artwork

On December 2, the operator provided all 69 remaining category PNGs in `icons/`. Each file decoded at the expected dimensions and matched an exact Edu category path from the source section page. The panel copies use the corresponding Checkupino category slugs as filenames. The five preview assets retain their recorded file hashes. The live local catalog at revision 8027 resolves all 74 subcategory tiles to these PNGs. Patient Follow-up lists articles directly.

The Education template uses local bundled images and displays each whole icon within the existing tile. Eighty-seven focused frontend tests, TypeScript, lint and format checks passed. On December 2, the rebuilt local panel `42656a82` served all 74 category assignments, backed by 73 distinct PNGs because two Staff training tiles share the same source artwork. HTTP readback matched the PNG hashes. The local Farsi patient reader served the published article and its two cover variants. The previous panel is available as `checkupino-admin:rollback-running-fb48aa9c8a8c`. Private assignment and build receipts are in `.local/wordpress-import/sapiba-edu-category-icons-2026-12-02/`. [Admin-only build](../ai-context/modules/admin-panel.md#taxonomy-and-translation-editor)

## Import sequence

1. The five [read-only inventory exports](../../scripts/content/wordpress/edu-source-inventory.sql) are complete. They establish the complete category tree, named section coverage and title shortlist above.
2. The two [read-only Farsi content exports](../../scripts/content/wordpress/edu-source-content.sql) are complete. The body review records matching text, language exceptions, and the remaining source holds by WordPress post ID.
3. Use the joined preview to create or resolve the parent and child terms before saving the linked Farsi drafts. Preserve the two exact existing definitions, the recorded Edu paths, the separate Edu article identities and the publication holds.
4. Verify the sidebar, section template, subcategory list and article reader in English and Farsi. Preserve the original Edu hierarchy and use a scoped rollback when loading reviewed articles.

## Remaining Farsi drafts

The operator accepted the three-draft preview on December 1. The next package uses the two received CSV exports, the body review and the reviewed taxonomy join. All 1,433 remaining Farsi posts have classic source text. The normalized drafts preserve visible text and order. The package carries 2,042 source taxonomy links plus one Education tag per draft. The 1,379 posts with source presentation or review holds carry those holds into their bindings. The 19 canonical pairs stay recorded for review. The received post metadata yielded zero literal SEO values for these drafts.

The full mapping contains 116 categories, one source tag and the Education marker. Nine definitions already existed at the pinned versions. The first attended pass created the other 109 definitions and 24 drafts at catalog revision 6618 under run `4a66c7a7-bc70-4790-b50f-6b28c359cd88`. MySQL readback verified all 1,433 payloads, the three accepted preview versions, 798 published articles, nine recommendation rules and two jobs. The isolated native load proved batch rollback, resumption and repeat-run verification.

Resume from the project directory while the local backend is running. The import prompts for the local administrator's credentials. In case of an interrupted pass, run the same command again. Each committed batch retains the original source and native version IDs in the existing import receipts.

```powershell
$eduSha = (Get-FileHash -Algorithm SHA256 -LiteralPath '.local/wordpress-import/sapiba-edu-remaining-2026-12-01/package.json').Hash.ToLowerInvariant()
docker exec -it --user 33:33 --workdir /var/www checkupino_app php scripts/content/wordpress/apply-sapiba-edu.php --apply $eduSha
if ($LASTEXITCODE -ne 0) { throw 'The Edu draft pass stopped.' }
docker exec --user 33:33 --workdir /var/www checkupino_app php scripts/content/wordpress/apply-sapiba-edu.php --check $eduSha
```

The operator completed that run the same day. MySQL readback verified 1,433 committed drafts and zero pending at revision 8027. With the three preview drafts, the catalog contains 1,436 native Edu drafts, 3,484 taxonomy links and 1,382 drafts with publication holds. The Farsi source tag is on post 46809. Read-only fingerprints matched the previous Checkupino article and taxonomy catalog, queue and Profile cover index.

A failed batch rolls back automatically. The native archive and retirement actions can roll back this run's article and term visibility using its import items. Archive its drafts first, then retire its newly created terms from children to parents. The accepted preview has a separate run. [Package builder](../../scripts/content/wordpress/prepare-sapiba-edu.mjs) · [Attended loader](../../scripts/content/wordpress/apply-sapiba-edu.php)

## Responsive Edu covers

The generator keeps the largest cover within a 1,600-pixel maximum edge and creates up to two smaller JPEGs at about half and a quarter of its width. Every height is computed from the cover's proportions, and JPEGs are only included when they save bytes. The browser selects a file through `srcset` and `sizes` on the Education list and article page and in the admin list, reader and editor. The cover layout renders the whole image. The three preview assignments reuse their accepted primary JPEGs.

On the fever article cover, Chrome selected the 218 × 309 JPEG weighing 13,792 bytes for a narrow slot and the 874 × 1,240 JPEG weighing 91,927 bytes for a wide slot. The PHP tests checked the existing authenticated media routes and the patient version requirement. The panel source passed 86 focused tests and TypeScript.

The operator generated the full set and rebuilt the local panel on December 1. Assignment verified every JPEG's checksum and dimensions. Local readback confirmed 1,390 covers, 2,779 smaller JPEGs, and six application samples. Panel `fb48aa9c` is healthy and serves the Education bundle with cover sizes. The 46 posts without verified originals have the blank-cover treatment, including post 22397. The signed-in patient check follows publication review.

The local import evidence is in `.local/wordpress-import/sapiba-edu-remaining-2026-12-01/`. It records the import, cover assignment and prior Edu indexes. These commands produced the completed cover set.

```powershell
node scripts/content/wordpress/prepare-sapiba-edu-covers.mjs --all
if ($LASTEXITCODE -ne 0) { throw 'Edu cover generation stopped.' }
$coverSha = (Get-FileHash -Algorithm SHA256 -LiteralPath '.local/wordpress-import/sapiba-edu-remaining-2026-12-01/covers/covers.json').Hash.ToLowerInvariant()
docker exec --user 33:33 --workdir /var/www checkupino_app php scripts/content/wordpress/install-sapiba-edu-covers.php --all $coverSha
```

The generator reads the verified originals. The assignment script checks each JPEG and resolves its native article through the saved Edu binding. It saves the previous Edu index by its hash in the private staging folder before replacing it. Retain the prior JPEGs so the saved index can be restored. The admin-only build serves the new cover layout. [Cover generator](../../scripts/content/wordpress/prepare-sapiba-edu-covers.mjs) · [Assignment script](../../scripts/content/wordpress/install-sapiba-edu-covers.php) · [Admin-only build](../ai-context/modules/admin-panel.md#taxonomy-and-translation-editor)

## Local Education publication

On December 2, the operator authenticated the publication of 54 Farsi drafts with empty import hold lists. Their original WordPress extracts have no summaries. The native editor recorded new versions in the current article format using empty SEO fields and the source titles, bodies and taxonomy version links. The original draft versions and the private pre-publication receipt identify each item.

MySQL readback at revision 8243 verified 54 published Edu articles, 1,382 held drafts and 216 editorial audit records. The library has 852 published articles. The native patient reader returned source post 47449 in its Human Body category and article view, and streamed its 3,442-byte cover variant. The held preview post 49478 is absent from patient reads. The exact publication and patient readback receipt is in `.local/wordpress-import/sapiba-edu-remaining-2026-12-01/publication-acceptance-2026-12-02.json`.

The seven Education menus included 28 distinct articles from this first release. They appeared in Staff training, Family health, Human Body and Health calendar. Another 26 published articles belonged to source categories outside the seven menus. Their Edu reader URLs are available with patient access.

Later on December 2, the operator approved and authenticated publication of all 1,382 remaining Farsi Edu drafts in the local demo. The native writer saved versions in the current article format and published them in transactions of up to 24. Each transaction retained the exact Farsi title, body, taxonomy versions and original hold list. The private pre-publication receipt records the draft and hold state for each item.

Final MySQL readback at revision 13771 verified all 1,436 Edu articles published, 1,382 retained hold lists and 5,528 new editorial audit records. The total published library has 2,234 articles. The patient reader returned all three preview articles and their responsive cover variants. The seven Education sections contain 1,301 distinct published articles. The other 135 belong to source categories outside those menus and are available through their Edu article links. The 19 cross-catalog pairs have their canonical review records. See `.local/wordpress-import/sapiba-edu-remaining-2026-12-01/full-publication-acceptance-2026-12-02.json`.

## Patient presentation

The patient sidebar has one localized **Educational Content** group. Its seven submenus are Staff training, Patient follow-up, Discharge education, Family health, Self-care, Human body and Health calendar.

Each submenu opens a dedicated section page using one shared Checkupino template. Tiles show the immediate subcategories with an icon and label. A tile opens the selected category, and each post opens a dedicated Education article page with navigation back to its category. Patient follow-up lists posts directly because its source root has no child categories.

The selected category view shares the My Articles card grid, including responsive covers and article links. Its search checks published titles, summaries and slugs within the selected category. Pagination and the article reader keep the search and page in the URL. The deployed local panel `261468a8` serves the shared card bundle and all 74 icon mappings. The native reader returned the matching Farsi article and its cover sizes for a live Self-care category search. Twenty-two frontend tests, 18 PHP tests and TypeScript passed. The rollback panel is `checkupino-admin:rollback-42656a82d8ac`.

The local panel `b1208347` adds a Velzon primary Read article button and a link on each shared card cover. The cover, title and button open the same article with its category search and page. Twenty-two focused frontend tests verified the click paths, and both served routes returned HTTP 200. The preceding panel is retained as `checkupino-admin:rollback-261468a8dd91`.

The December 3 local panel `a43f3cef` displays five cards per desktop row across My Articles and Education, including articles assigned directly to a main category. Card covers fill their columns at their original proportions. Article readers place For You first and Related Articles second below the content. Both use the selected category when the article belongs to it and otherwise use the first assigned category. For You applies the existing recommendation rules within that category before taking the six highest-priority results. Related Articles loads up to twelve other published articles from the same category and library. Both sliders show five cards at 1,200 px and above, three and a half from 768 px, and one and a half below 768 px.

Chrome with synthetic responses verified both desktop grids, English and Farsi navigation, the three slider widths, and the empty For You case. The live Farsi Self-care reader returned twelve related articles with responsive covers and zero personal matches at catalog revision 13771. Forty focused frontend tests and 31 PHP tests passed. The rollback panel is `checkupino-admin:rollback-b12083476c81`.

The local panel `5dbc311b` places the previous and next buttons opposite each slider heading, on the left in Farsi and the right in English. Chrome verified the alignment and independent navigation for both sliders. The preceding panel is retained as `checkupino-admin:rollback-a43f3cef20d0`.

The local panel `b9ad3a1b` uses one column for the My Articles reader. The cover is centered, with author details and article content stacked below it. Farsi Previous points right and Next points left in both sliders. Chrome verified the rendered icons in both languages and the reader layout on desktop and mobile. The preceding panel is retained as `checkupino-admin:rollback-5dbc311bcf64`.

## Production release

On December 4 the operator approved release of all 1,436 Farsi Education articles on the VPS. The release transferred their published snapshots, category placements, 1,545 import receipts with their audit links, and all 1,382 recorded hold lists. The public panel serves the five-card grids, the single-column My Articles reader, and both sliders with the corrected Farsi arrows. The release installed 1,390 covers with 2,779 smaller JPEGs. The other 46 articles use the missing-cover display.

Production MySQL readback verified revision 13771 and 2,234 published articles. The ordinary library returned its 798 articles, and all nine recommendation rules still resolve their 11 exact article targets. The native patient reader opened all seven Education sections, listed the expected 12 related articles in a Farsi category and streamed a responsive cover. The HTTPS login, compiled bundle and API health returned 200. Guest JSON endpoints returned 401, the CSRF cookies were Secure, and Chrome rendered the Farsi sign-in page. The focused checks passed 127 frontend tests and 39 PHP tests. The signed-in browser editing walkthrough remains open. [VPS operations](PRODUCTION_OPERATIONS.md#current-vps)

The serving app image is `checkupino-app:vps-edu-readers-2026-12-03` with image ID `b304277b`. The Caddy site is `/opt/checkupino-public/site-edu-readers-2026-12-03-d40212e5`. The VPS keeps the previous image and the verified database, storage and configuration backups in `/opt/checkupino-preview/updates/edu-readers-2026-12-03/before`. The release folder also records the transfer digests and reader checks. A rollback to the older app must withdraw the exact Education publication first, since that reader predates the Education filter. The scoped release transfer includes a withdrawal operation that retains the article versions and checks the catalog revision before archival.

Education uses its own article records and the reviewed taxonomy mapping. The Education menu serves the seven requested roots. The wider Edu inventory retains the other source categories for later placement decisions.

The November 30 source uses the `sapiba-education` tag on the published article version to select Education entries. The six new roots use `sapiba-edu-<section>` slugs, and Education subcategories use the same prefix. Self-care uses the existing `selfcare` root definition, with Education-prefixed children under it. The reader uses the native article and taxonomy schema. The patient APIs are `GET /api/my/education/sections/{section}` and `GET /api/my/education/articles/{articleId}`.

The isolated checks passed 26 API tests with 261 assertions and 30 frontend tests, plus TypeScript. Coverage includes reused Self-care taxonomy, multi-section links, the Follow-up leaf, reader separation, patient access, and English and Farsi navigation. The running local panel is the existing November 22 build. The Education menu is ready in source for the patient preview.
