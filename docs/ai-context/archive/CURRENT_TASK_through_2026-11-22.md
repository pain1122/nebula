> Historical queue through November 22, 2026 (Asia/Tehran). See the [current priority list](../../../CURRENT_TASK.md) for active work.

# Current Task

November 22, 2026 (Asia/Tehran).

## Active path for Sapiba suggestions

The operator prioritized recommendation conversion and matching. Mapping `wordpress-article-lists-2026-11-20.3` uses the original ACF conditions and all 11 exact article links. The seven rules that use dated health answers require explicit patient confirmation every 30 days from the last confirmation. The development library now has 798 published articles, including all 796 accepted Sapiba imports. The 785 bulk articles are available through general reading and their category links. [Mapping and confirmation](../../../docs/deployment/wordpress-acf-feature-comparison-2026-11-20.md#30-day-answer-confirmation) · [Library publication](../../../docs/deployment/wordpress-sapiba-bulk-2026-11-20.md#development-library-publication)

1. [x] **Verify recommendation matching.** All nine populated lists selected their exact source post IDs across 18 synthetic checks with the native evaluator. The tests cover the Female dependency for pregnancy, independent list matching, combined answers, missing, unknown, declined and out-of-window facts, and both empty lists. The review packet contains EN/Farsi draft copy for all nine groups. [Matching verification](../../../docs/deployment/wordpress-acf-feature-comparison-2026-11-20.md#recommendation-only-verification)
2. [x] **Implement answer confirmation for the seven imported rules.** When confirmation is due, patients can expand **Review your health answers** on the dashboard, the suggestions archive or an article sidebar. They can confirm the saved answers, open the health editor, or skip. The owner-only health write saves the confirmation separately from the answers. Each confirmation is valid for exactly 30 days. Pregnancy appears only for Female. Isolated tests cover the time boundary, stale revisions, repeated confirmation and EN/Farsi visibility.
3. [x] **Prepare the review inputs for the nine populated lists.** The packet includes bilingual audience and limitation text, the verified definitions and exact article links, and candidate references. The two empty lists are unconfigured. [Review inputs](../../../docs/deployment/wordpress-acf-feature-comparison-2026-11-20.md#rule-review-inputs-for-the-nine-populated-lists)
4. [x] **Prepare and verify equal-priority authoring candidates.** Set the proposal to the native default priority `0` for all nine groups. In isolated SQLite, nine definitions and 11 synthetic targets passed the normal recommendation lifecycle. Ten matches yielded the same six results in English and Farsi. [Authoring rehearsal](../../../docs/deployment/wordpress-acf-feature-comparison-2026-11-20.md#equal-priority-authoring-rehearsal)
5. [x] **Record the operator's display priorities.** Pregnancy `10`, cigarette or hookah use `9`, lipids `8`, blood pressure `7`, diabetes `6`, stress `5`, both gender lists `3` and low physical activity `2`. Verify the six-result projection against the prior synthetic match sets. [Selected display order](../../../docs/deployment/wordpress-acf-feature-comparison-2026-11-20.md#operator-selected-display-order)
6. [x] **Verify live authoring prerequisites read-only.** At the preflight, all nine payloads returned `409` at the published-target guard, both recommendation flags were off, and the six tables were absent. [Native preflight](../../../docs/deployment/wordpress-acf-feature-comparison-2026-11-20.md#native-authoring-preflight)
7. [x] **Record publication approval for the 11 linked articles.** The operator chose to publish the linked targets as stored and accepted the documented legacy elements being deferred. [Publication blockers](../../../docs/deployment/wordpress-acf-feature-comparison-2026-11-20.md#linked-article-publication-blockers)
8. [x] **Prepare attended publication of the exact development drafts.** The operator approved publication as stored with the legacy elements deferred. The private runner verified all 11 versions at revision 855. An isolated test passed 18 assertions covering ordinary editorial publication, restoration of the import holds and rollback after a later version conflict. [Attended publication](../../../docs/deployment/wordpress-acf-feature-comparison-2026-11-20.md#attended-development-publication)
9. [x] **Complete and verify the authenticated publication.** All 11 original versions are published at revision 888. The rollback snapshot, article audits, retained holds and unchanged two-job fingerprint were verified. All nine recommendation payloads now pass native content validation. [Publication verification](../../../docs/deployment/wordpress-acf-feature-comparison-2026-11-20.md#attended-development-publication)
10. [x] **Restart the development stack, deploy the rebuilt panel and publish the bulk articles.** The compatible admin image is healthy. All 785 approved versions, 894 pinned category links, 2,355 editorial audits and the two queued jobs match at article catalog revision 3243. Retain the 32 batch rollback snapshots and the prior admin image. [Library publication](../../../docs/deployment/wordpress-sapiba-bulk-2026-11-20.md#development-library-publication)
11. [x] **Simplify rule authoring to one table and root-admin access.** The current rule stores its criteria, bilingual copy, priority, enabled status and article links. Edits update the same record. The editor and API use root-admin authority, and a per-rule edit counter protects against stale saves. [Root-admin authoring](../../../docs/deployment/wordpress-acf-feature-comparison-2026-11-20.md#root-admin-rule-authoring)
12. [x] **Deliver the Sapiba recommendation import.** The scoped script verifies the accepted packet and 11 exact publication links, then saves all nine rules disabled through native authoring. The real article snapshots and synthetic patient profiles passed 210 assertions for import, replay, rollback, priority, EN/Farsi and rolling confirmation. [Import verification](../../../docs/deployment/wordpress-acf-feature-comparison-2026-11-20.md#sapiba-recommendation-import)
13. [x] **Deploy root-admin authoring and complete the attended import.** The one-table migration ran in development as batch 9. The root-admin import saved all nine rules disabled on the initial authoring rollout. The read-only check matched all 11 article links, nine rule IDs and nine audit records. [Development rollout](../../../docs/deployment/wordpress-acf-feature-comparison-2026-11-20.md#development-authoring-rollout)
14. [x] **Enable Sapiba matching in the main local app.** The operator approved local matching and authenticated as root admin to enable the nine exact rules. Panel image `79478160` opens answer confirmation on the patient dashboard when it is due. The original synthetic patient saw the men’s article and confirmation dialog in English and Farsi. Confirmed low activity adds the two linked activity articles. [Matching verification](../../../docs/deployment/wordpress-acf-feature-comparison-2026-11-20.md#main-local-patient-matching)

Shared doctor recommendations are live locally. Section 4e records the rollout. Section 5 tracks served rule controls and patient checks. The attended health save has its own gate in section 2.

## Imported article thumbnails and contents

- [x] Check the original thumbnail URLs. Chrome decoded all 20 sampled covers from the panel origin. The exported attachment records supply 793 URLs for the 796 imported posts. Three have no featured image. [Thumbnail evidence](../../../docs/deployment/wordpress-sapiba-bulk-2026-11-20.md#thumbnails-and-article-contents)
- [x] Remove the verified WordPress contents fragments in the patient reader and build clickable contents from native section headings. The cleanup script verified 796 versions and exported 644 cleaned bodies containing 1,043 fewer legacy fragments. The original published versions remain available for rollback. [Cleanup scope and script](../../../docs/deployment/wordpress-sapiba-bulk-2026-11-20.md#thumbnails-and-article-contents)
- [x] Verify the served patient view. Panel `da07c930` displayed a real imported cover and nine section links. Signed-in desktop and mobile checks confirmed link clicks, direct section links, retained bibliography and the linked recommendation card. [Browser verification](../../../docs/deployment/wordpress-sapiba-bulk-2026-11-20.md#thumbnails-and-article-contents)
- [x] Receive and reconcile all ten thumbnail ZIPs. Install 793 verified local cover copies and serve them through the published patient article media endpoint. The served panel is `ad71b51e`. [Local thumbnail delivery](../../../docs/deployment/wordpress-sapiba-bulk-2026-11-20.md#local-thumbnail-delivery)
- [x] Fit shared blog card covers to their card width with `w-100`. The dashboard, library, detail cover, related thumbnails, and inline image layouts fit at 1440 px and 390 px on panel `c46afe04`. [Image width verification](../../../docs/deployment/wordpress-sapiba-bulk-2026-11-20.md#local-thumbnail-delivery)

## Imported article and taxonomy SEO

- [x] Check the 796 imported posts and 44 imported categories against the source export. The posts have no saved SEO titles, descriptions, keywords, canonical overrides or excerpts. The 49 exported tags have empty descriptions and zero links to the accepted posts.
- [x] Prepare the two November 22 source collection kits. The phpMyAdmin kit covers the posts, taxonomy descriptions, relationships and Yoast data. Ten File Manager helpers cover all 793 known thumbnail files and include the mapping needed for local intake. [Collection kits](../../../docs/deployment/wordpress-sapiba-bulk-2026-11-20.md#november-22-source-collection-kits)
- [x] Verify the six November 22 exports. All 796 posts, 44 categories, 49 tags and 905 category links reconcile. Yoast contains shared title templates, empty description templates and zero eligible post or term SEO values. All category and tag descriptions are blank. The metadata import has zero eligible changes. [Intake result](../../../docs/deployment/wordpress-sapiba-bulk-2026-11-20.md#november-22-metadata-intake)
- [x] Apply and publish source-derived Farsi SEO titles and descriptions for all 796 imported articles and 44 categories in local development. Catalog revision 6471 has no pending items. All nine recommendation rules resolve to their 11 linked articles, and the native patient reader still serves the covers and cleaned contents. [Development SEO update](../../../docs/deployment/wordpress-sapiba-bulk-2026-11-20.md#development-seo-update)

## Local shipment and presentation

The operator selected the local stack for this release and Cloudflare for the presentation. The production host is undecided. The current local candidate is panel image `78b9b5ec` with article catalog revision 6471. [Presentation handoff](../../../docs/deployment/phone-demo-2026-11-08.md#november-21-local-shipment)

- [x] Extend session password confirmation to 12 hours and move health information confirmation inline. The running API returned a 43,200-second window. The rebuilt panel passed the simulated overdue review and password prompt on the signed-in English desktop and Farsi mobile dashboard, plus navigation to the suggestions archive. [Health review details](../../../docs/deployment/wordpress-acf-feature-comparison-2026-11-20.md#30-day-answer-confirmation)
- [x] Verify signed-in general reading on the local candidate. A synthetic patient opened the library, an imported Farsi article and its category archive in English and Farsi at desktop and mobile widths. The library returned 798 articles. Patient access to rule authoring returned 403 and logout restored guest refusal.
- [x] Prepare a localhost recommendation preview for three synthetic patients. The isolated database uses the 11 verified published articles and nine Sapiba rules. All three patients matched their expected posts in English and Farsi. The pregnancy profile starts with confirmation due, and its pop-up and two initial cards were verified in the browser. A fresh rebuild matched the served panel and all three accounts passed the `127.0.0.1:8092` browser sign-in form. The private evidence and sign-ins are in `.local/sapiba-patient-preview-2026-11-21-52fe1ef3/`.
- [x] Check the local Cloudflare presentation prerequisites. The client and preview helper are available, the loopback preview port is free and the backend preflight passed.
- [ ] When starting the presentation, verify the current Cloudflare link and synthetic login before sharing it.

## Recorded WordPress checkpoints

**All seven native MySQL cases passed for fixed-pilot draft persistence.** The [November 20 source delivery](../../../docs/deployment/wordpress-pilot-persistence-source-2026-11-20.md) implements the approved three-table schema source, atomic ordinary draft and category writes, exact replay and publication holds. Isolated PHP passed 10 tests and 139 assertions. The [native receipt](../../../docs/deployment/wordpress-pilot-native-mysql-2026-11-20.md) binds all 34 source hashes and the pre-import catalog and queue. The [comparison matrix](../../../docs/deployment/wordpress-source-comparison-2026-11-19.md), [corpus review](../../../docs/deployment/wordpress-corpus-patterns-2026-11-19.md) and [six-post mapping version](../../../docs/deployment/wordpress-body-mapping-samples-2026-11-19.md) remain the source evidence.

The attended [Sapiba pilot import](../../../docs/deployment/wordpress-pilot-persistence-source-2026-11-20.md#sapiba-article-import) saved all 11 native article drafts and four categories at catalog revision 30. The stored Farsi titles, full bodies, exact category versions, audit records and publication holds match the approved package. The first eight bindings, original catalog entities and two-job fingerprint match their earlier receipts. The selector is clear. Every pilot ACF article reference now resolves to an exact native draft version.

The [Sapiba Farsi bulk import](../../../docs/deployment/wordpress-sapiba-bulk-2026-11-20.md#verified-after-apply) completed at revision 855. All 785 held drafts and 40 categories, including 894 pinned category links, match the package. The catalog contains 798 articles and 45 categories. The original pilot, prior rows and two-job fingerprint match. The 3,517 later non-Farsi rows have a separate review ledger.

The [taxonomy and translation editor update](../../../docs/ai-context/modules/admin-panel.md#taxonomy-and-translation-editor) adds bilingual rich descriptions and SEO to categories and tags. The category parent picker follows the panel theme and loads more options within the dropdown. Hiding article translation fields preserves the title, summary, body and SEO through a save. The active admin image is `0bf2ac81`. The catalog matches all 15 pilot receipt entries. The signed-in taxonomy and translation control checks remain open.

The [accepted pilot](../../../docs/deployment/wordpress-stabilization-pilot-2026-11-19.md) remains the regression anchor with 41 focused tests, 11 actual-input sync scenarios, 11 ordinary stored reads, eight software recommendation cases and six client tests. Its dry run identifies 11 articles and four categories as new. All 11 carry shortcode holds and nine have deferred inline images. Health profiles and simulated sync edits/bindings are the synthetic inputs. The [original handoff](../../../docs/deployment/wordpress-import-handoff-2026-11-19.md) indexes the immutable accepted artifacts.

Agreed method: trace each source post's content, metadata, taxonomies and recommendation references to its converted representation, then classify the remaining received corpus for matching/additional patterns. The pilot's recommendations originate in shared ACF option lists, not solely per-post metadata. Do not assume universal coverage or invent criteria for unlinked articles. Preserve the fixed pilot as a regression anchor; source comparison/pattern inspection precedes the concrete persistence proposal.

The user raised the [article body and Preview limit](../../../docs/deployment/article-body-policy-2026-11-19.md#november-20-capacity-increase) to 500,000 UTF-16 units and 2,000,000 UTF-8 bytes per language, with 8 MiB article draft and translation JSON. Isolated Laravel 133/1,028 and Velzon 121 pass. The operator retained and activated the matching reader. All 11 live drafts round-trip through the ordinary backend snapshot reader.

The recorded served Preview matched the complete Farsi text, reading order and links for two held native drafts on panel image `0bf2ac81`. This is the earlier article review checkpoint. Source supports the Female-only pregnancy field and the 30-day answer confirmation. [Signed-in acceptance](../../../docs/deployment/wordpress-recommendation-full-preview-2026-11-19.md#november-20-signed-in-preview) · [Profile field alignment](../../../docs/deployment/wordpress-acf-feature-comparison-2026-11-20.md#profile-field-alignment)

Source prefix `viqmRz74I_`; content/term/option links reconcile. Media metadata returned3301/3303 candidates:3074 JPEG/PNG and227 WebP, with two noncurated references unresolved. The curated13 profile-site plus91 main-site files are received privately; bytes are verified, not scanned/admitted. Broader media bytes remain separate. Preserve long-body, timezone and1634 title-review flags; no SQL restore or personal matching activation.

Stages 2 through 4f record delivered milestones and remaining gates. Checked items record their dated acceptance. Detailed history remains in [content/panel delivery](../../../docs/deployment/content-delivery-completed-2026-11-18.md) and [recommendation source/MySQL delivery](../../../docs/deployment/recommendation-source-completed-2026-11-18.md). Follow the recommendation path above for active work. Sections 5 and 6 track deferred live activation and release rehearsal.

## 2. Patient health foundation and activation - delivered; attended save open

[Activation and evidence limits](../../../docs/deployment/patient-health-activation-2026-10-22.md).

- [x] Deliver encrypted owner-only health snapshots/biometric history, fixed bilingual condition/allergen IDs, dated measurements, age/BMI and explicit none/unknown/declined states.
- [x] Apply the approved two-table development activation and accept the retained EN/Farsi profile controls, history presentation and patient-only privacy boundaries at the recorded checkpoint. Preserve the existing encryption key; no repeat migration/reset is required.
- [ ] When separately authorized and attended by the user, accept an ordinary synthetic health save/read/history/audit and uncertain-delivery/recovery check. This remains separate from the personally deferred display-name/profile save; do not perform or repeatedly request that deferred save.

## 3. Article and taxonomy administration - delivered; managed health terms deferred

[Article authoring](../../../docs/deployment/article-authoring-layout-2026-10-23.md), [native MySQL acceptance](../../../docs/deployment/article-mysql-2026-10-23.md) and [latest body/Preview source gate](../../../docs/deployment/article-body-policy-2026-11-19.md).

- [x] Deliver the approved versioned bilingual article/category/tag administration, retained Velzon/CKEditor language tabs, English slugs and SEO controls. Topics remain removed; content-manager role creation remains separate.
- [x] Deliver ordinary audited drafts, exact-version editorial review/publication/archive, immutable history/recovery and scoped reader/writer/UI/MySQL acceptance. Current direct Save/Publish behavior supersedes the older password/reason/reconfirmation UX for those article actions; server authority/revisions/audits remain enforced. Do not replay accepted MySQL writers.
- [x] Add bilingual rich taxonomy descriptions and SEO, fix the category parent picker, and make the article translation checkbox control field visibility. The existing taxonomy history table stores the new format without a migration.
- [x] Add fullscreen to the shared CKEditor toolbars, set the taxonomy editing area to 300 px, and widen the profile and tag dialogs on larger screens. Source and isolated Chrome checks passed. Admin image `0bf2ac81` is healthy.
- [ ] Check category and tag editing, the parent picker in both themes, and the Farsi visibility toggle in the signed-in panel.
- [ ] Before enabling managed medical-term edits, deliver stable kind-specific IDs, inactive-term rejection for new assertions, retained historical/catalog-version readers and no ID reuse. Preserve original patient assertions and missing/none/unknown/declined semantics; current fixed catalog activation does not authorize term mutation.

### 3b. File Manager, editorial images and scheduling - delivered foundations; hardening deferred

[Real editorial image acceptance](../../../docs/deployment/article-media-real-acceptance-2026-10-24.md), [Velzon File Manager](../../../docs/deployment/velzon-file-manager-embedded-2026-10-25.md) and [current deferred queue](#media-scheduling-and-other-deferred-work).

- [x] Deliver the shared retained File Manager, whole-row selection, CKEditor image insertion and thumbnail controls with purpose-separated JPEG/PNG admission, private delivery and immutable references. Recorded synthetic engine/parser/upload/Save/Publish/recovery acceptance is historical; the received WordPress images are not admitted by it.
- [x] Deliver article scheduling preferences, exact-version source controls and the bounded dedicated publisher. The local publisher was subsequently enabled with basic ticks verified; full schedule contention/failure/restart acceptance remains open.

Remaining File Manager folder ACL, native media MySQL, remote S3 lifecycle, orphan reconciliation, additional formats and scheduled-publication acceptance are tracked once in the deferred queue below. Thumbnails and broader media work do not block the active text/recommendation import slice.

## 4. Patient article discovery - delivered baseline; imported-content acceptance separate

The retained patient library uses `/panel/my/articles` and `/panel/my/articles/:articleId`. General reading works with personal matching off. The [local shipment](#local-shipment-and-presentation) records signed-in acceptance for the imported library and category archive.

### 4a. Reader and retained-page contract - delivered

- [x] Approve and define the patient-only list/detail/filter/media contract, public ULIDs, complete-translation fallback, paging and EN/Farsi states. Retain Velzon blog grid/overview, author/sidebar composition and categories/tags; no patient health values in URLs or new public SEO routes.

### 4b. Published readers - delivered

- [x] Deliver fresh patient/account authority, published-version-only discovery/detail, bounded search/filter/paging and privacy-safe attribution. Refuse drafts/archives and unauthorized image/reference/integrity access without exposing staff, audit, storage or private medical fields; pass the scoped isolated reader tests.

### 4c. Retained patient interface - delivered

- [x] Wire the agreed routes, navigation, real API grid/detail, categories/tags/search/paging, whole-translation fallback and safe article rendering. Preserve EN/Farsi direction, keyboard/focus, deep links, reload/back and responsive behavior within the recorded library scope.

### 4d. Integrated library candidate - accepted checkpoint

- [x] Accept the recorded EN/Farsi desktop/mobile list/detail/search/filter/paging and role/guest/logout/revocation boundaries, with useful no-image/general-reading states. The no-health prerequisite has separate isolated API proof; do not turn the existing seeded native account into a claim of a new attended health save.
- [x] Record the authorized synthetic publication/draft/archive/media scenarios, candidate/source bindings, failures and rollback/history boundaries in [library delivery](../../../docs/deployment/patient-article-library-2026-11-01.md). Later dashboard/WordPress changes need their own acceptance; do not replay these completed writers.

### 4e. Full-length showcase and sidebar reading - delivered checkpoint

- [x] Deliver the repeat-safe bilingual full-length showcase with supported text formats and verified block/side/inline/captioned images, plus general published related reading below the retained author block. Personal clinical matching remains section5.
- [x] Accept the recorded seed/read/media and served EN/Farsi desktop/mobile showcase gates, preserve original populated-demo rows and record rollback in [showcase delivery](../../../docs/deployment/article-showcase-2026-11-01.md). This does not authorize reseeding the current database or admit the new WordPress content.
- [x] Add **Recommend articles** beside **Medical files** for assigned doctors on confirmed and completed reservations. Each patient's published article choices are shared across their assigned doctors, with one database row per patient and article. Patients can see the shared recommendations on their dashboard or at `/panel/my/articles?assigned=1`. The four role API suites cover repeat requests, denied access, validation and rollback after an audit failure.
- [x] The operator applied the shared recommendation migration as batch 10 and rebuilt the local panel. MySQL has the composite patient/article key and both foreign keys. On panel `78b9b5ec`, signed-in English desktop and Farsi mobile checks found all 798 published articles in the doctor picker beside **Medical files**, and the demo patient reached their own empty recommendation archive. Reciprocal doctor and patient route denials passed. Private evidence is in `.local/wordpress-import/shared-doctor-articles-2026-11-22/served-verification.json`.
- [ ] Add per-patient article assignments to authorized patient creation and editing. Staff can add or remove published articles, and patients can see their own assigned reading alongside general and rule-based suggestions.

## 4f. WordPress blog import and synchronization - active priority

Resume from the [active path](#active-path-for-sapiba-suggestions). The [export-first plan](../../../docs/deployment/wordpress-import-sync-plan-2026-11-18.md) records file boundaries. Keep source exports under ignored `.local/wordpress-import/` and preserve stable local article and term IDs, bookmarks and immutable history.

- [x] **Pilot only:** deliver versioned content/source/term/Farsi/SEO mapping and classification for the11 recommendation-linked articles and4 categories. Preserve92 selected metadata rows, original source identities and deferred shortcode/image references; no fake translation/author or truncation. All4,439 other exported rows remain outside this pilot. [Milestone and evidence](../../../docs/deployment/wordpress-stabilization-pilot-2026-11-19.md).
- [x] Pass 41 planning tests and 11 actual-pilot scenarios covering unchanged replay, changed source, duplicate slugs, local state/edit conflicts, incomplete data, missing-source nondeletion and partial resume simulation. All 11 ordinary bodies and stored reads, eight recommendation selections and six client Preview and reader tests pass.
- [x] Record the fixed pilot's original mapping limits. Six populated lists needed explicit freshness, pregnancy was unsupported in that mapping, and two lists were empty. Preserve unknown, missing, declined and stale handling, independent-list union and exact IDs. The 30-day software examples were fixtures. The 137 screening predicates are tracked separately.
- [x] Compare the 11 real source IDs, metadata, taxonomy and recommendation pointers with the accepted ordinary target results. Classify the remaining received corpus with reproducible private evidence and verify a 12-post ordinary text sample. [Matrix](../../../docs/deployment/wordpress-source-comparison-2026-11-19.md) and [pattern coverage](../../../docs/deployment/wordpress-corpus-patterns-2026-11-19.md).
- [x] Verify the 41 ordered static builder fields for 22748, both paired source bodies, five and three paragraph boundaries, and 18 surviving links under the separate mapping version. Preserved the legacy carousel as provenance. Scope language and title-review decisions to the evidence and carry media and clinical holds forward. [Six source and ordinary stored-read specimens](../../../docs/deployment/wordpress-body-mapping-samples-2026-11-19.md).
- [x] Propose the minimum three-table source-binding/run/checkpoint persistence and the ordinary attended writer and publication-hold policy for the fixed pilot. [Proposal](../../../docs/deployment/wordpress-draft-persistence-proposal-2026-11-19.md).
- [x] Implement the approved additive migration source, opt-in existing API behavior and publication guard. Verify atomic rollback, exact replay, conflicts, ordinary flow compatibility and English/Farsi hold parsing. [Source delivery and operator test matrix](../../../docs/deployment/wordpress-pilot-persistence-source-2026-11-20.md).
- [x] Accept the seven [operator-run native MySQL cases](../../../docs/deployment/wordpress-pilot-native-mysql-2026-11-20.md) covering schema, contention, long JSON, immutable history, audit and checkpoint rollback, durable resume and publication holds.
- [x] Retain and verify the [compatible backend and panel rollback pair](../../../docs/deployment/wordpress-pilot-reader-retention-2026-11-20.md). Both image IDs and archive hashes, 22 backend files and five panel files match the receipt.
- [x] Save the scoped rollback snapshot and apply the one approved migration. Migration row 32, batch 8, three empty import tables and matching live catalog and queue are recorded in the [Sapiba runbook](../../../docs/deployment/wordpress-pilot-persistence-source-2026-11-20.md#sapiba-article-import).
- [x] Import and verify posts 20634, 21162, 21220, 21323, 23799 and 23839 and categories 6 and 8 through the attended writer. Save the native ID, version, hashes and ACF resolution in `.local/wordpress-import/sapiba-live-1795186773292/first-six-verified.json`.
- [x] Build and retain the matching 500,000-unit [Velzon reader](../../../docs/deployment/wordpress-pilot-reader-retention-2026-11-20.md) at `98793154`. Keep both verified archive pairs.
- [x] Select the 500,000-unit panel and verify its served editor entry, retained assets and health. Preserve the prior panel tag and both archive pairs.
- [x] Import and verify the five remaining drafts and categories 3 and 7 through the same package, with the original media and shortcode holds. Preserve the first batch and close the selector. Full receipt is `.local/wordpress-import/sapiba-live-1795186773292/pilot-import-verified.json`.
- [x] Resolve all eleven ACF article references to exact native draft IDs and versions. Check the two supported candidate definitions through the native parser. Preserve the six freshness holds, one pregnancy hold and two empty lists. Native rule authoring requires published articles. [ACF mapping](../../../docs/deployment/wordpress-recommendation-full-preview-2026-11-19.md)
- [x] Check the full held Farsi drafts for 24288 and 22832 in signed-in Velzon Preview. The longest body, the 21 body links in 22832, text order, Farsi fallback and publication holds all match. The article catalog remains at revision 30. [Signed-in acceptance](../../../docs/deployment/wordpress-recommendation-full-preview-2026-11-19.md#november-20-signed-in-preview).
- [x] Verify the six follow-up Farsi draft specimens against all five exports, the current catalog, and the ordinary preparation and stored reader. Four can use the existing source category 6. The other two need three new categories and one parent link. The received shared ACF lists reference zero of these six posts. [Next draft review](../../../docs/deployment/wordpress-recommendation-full-preview-2026-11-19.md#next-sapiba-drafts).
- [x] Prepare the approved Sapiba bulk slice with 785 verified Farsi drafts, 40 new categories and four exact reused pilot categories. All 825 items passed the live read-only preflight at revision 30 and the scoped data-only rollback snapshot is saved. The 3,517 later non-Farsi rows have a review ledger. [Bulk runbook](../../../docs/deployment/wordpress-sapiba-bulk-2026-11-20.md).
- [x] Verify the operator-run bulk import at catalog revision 855. All 825 native identities, versions, audit records and checkpoints match the package. The ordinary reader matched all 785 held Farsi drafts and the prior pilot. [Live bulk receipt](../../../docs/deployment/wordpress-sapiba-bulk-2026-11-20.md#verified-after-apply).
- [x] Reduce the 3,517 later non-Farsi rows to the English-only review list. Removed 2,093 non-English rows from the queue and reviewed all 1,424 English rows for suspicious or unrelated content. The English rows remain held. [English-only review and evidence](../../../docs/deployment/wordpress-sapiba-bulk-2026-11-20.md#english-only-editorial-review).
- [x] Apply the operator's medical-title filter to all 1,424 English rows. The 1,095 distinct titles yielded zero eligible posts. The pending English import list is empty. [Title-only review](../../../docs/deployment/wordpress-sapiba-bulk-2026-11-20.md#medical-title-filter).
- [x] Compare Sapiba's blog, ACF recommendations and other reading paths with native Checkupino features. All 11 verified shared ACF targets are in the pilot. The proposed handoff is one-time, with read-only export diffs only if Sapiba stays in editorial use. [Feature comparison and scope](../../../docs/deployment/wordpress-acf-feature-comparison-2026-11-20.md).
- [x] Prepare the Sapiba rule review packet with exact live draft bindings and EN/Farsi draft copy. Verify both gender definitions using five synthetic profiles. Six groups await freshness, and all 11 targets retain shortcode publication holds while legacy plugin rendering is deferred. [Rule review packet](../../../docs/deployment/wordpress-acf-feature-comparison-2026-11-20.md#native-rule-review-packet).
- [x] Compare field dependencies for the 11 source article selectors. Add the sole missing field, pregnancy, under Female in the owner health profile and evaluator. Map the original link to post 24288 in a separate version and retain the pilot and publication holds. [Field alignment and tests](../../../docs/deployment/wordpress-acf-feature-comparison-2026-11-20.md#profile-field-alignment).

## Dashboard and form acceptance - after the import

- [ ] Finish native EN/Farsi desktop/mobile dashboard acceptance. The suggestions archive link passed on English desktop and Farsi mobile. Complete saved and category archive link checks and the remaining locale/viewport combinations locally.
- [ ] Positive live bookmark/profile saves remain separately scoped; real MySQL bookmark contention is not established by source tests. The attended health-save gate is tracked in stage2 above.
- [ ] Verify served button-only customizer behavior and questionnaire name/phone prefill, including manual edits/clearing and account changes; source checks do not close this native browser gate.

## 5. Recommendation activation

The one-table root-admin workflow supersedes the archived six-table proposal and its isolated MySQL receipts. The mapping preserves the legacy ACF criteria and article links. [Root-admin authoring](../../../docs/deployment/wordpress-acf-feature-comparison-2026-11-20.md#root-admin-rule-authoring)

- [x] Apply the one-table development migration and deploy the compatible panel for root-admin rule authoring.
- [x] Verify operator-authorized matching for the nine rules in the main local app. The synthetic patient’s dashboard suggestions and confirmation prompt passed in English and Farsi.
- [ ] Verify root-admin save, re-edit and enable/disable controls in the served EN/Farsi panel. Keep the existing clinical holds for release beyond local development.
- [ ] Verify owner suggestions and general reading in the served EN/Farsi desktop/mobile candidate, then proceed to stage 6.

## 6. Integrated four-role rehearsal and demo freeze - deferred

Resume after the import, dashboard acceptance and section5 gates.

- [ ] Run one integrated candidate through patient/doctor/admin/root-admin, EN/Farsi and desktop/mobile: auth/navigation, current booking/payment availability, health, questionnaires/history, medical published history, article administration/library and reviewed suggestions.
- [ ] Distinguish historical accepted workflows, fresh source tests, deployed read-only checks and positive writes. Keep the attended health save, deferred personal profile save and unproven admin mutations explicit.
- [ ] Check account/session changes, CSRF, duplicate/uncertain delivery, audit/privacy and recovery across changed surfaces; avoid replaying completed business actions.
- [ ] Refresh walkthroughs and release/rollback notes, record known limits and freeze one identifiable candidate. Read-only rehearsal is not real-patient production readiness.

## Media, scheduling and other deferred work

These remain separate unless a reproduced import blocker requires a narrow prerequisite. Dated runtime statements are historical; reinspect before acting.

- [ ] Real MySQL media admission/retirement/publication interleavings and audit rollback. Earlier article/taxonomy MySQL acceptance is not evidence for these media cases.
- [ ] S3/SeaweedFS purpose-separated private lifecycle, ACL/access denial and failure acceptance. A source adapter and local-file tests do not prove the remote backend.
- [ ] Durable bounded orphan/stalled-upload reconciliation after ambiguous persistence. Current upload code intentionally leaves an inaccessible private orphan rather than deleting possibly committed data.
- [ ] File Manager folder authority across browse/search/select/upload and future move/copy/delete, with server-issued actor/purpose/action/expiry/revision context and deny precedence. The single-purpose folder is not an ACL system.
- [ ] Archive/audio/video validators, larger transport and resumable S3 multipart ownership/session/retry/cancel/abort/cleanup/capacity before enabling those formats.
- [ ] Deployed medical continuous-processing acceptance: ordinary synthetic upload through queue/scanner/parser to authorized access, progress, retries/duplicates/failures, outages/definition aging, integrity/audit and stop/recovery. Fixture handlers and an encrypted no-op worker probe do not replace the complete continuous-delivery matrix.
- [ ] Scheduled article publication acceptance: MySQL contention/rollback, due exact-version delivery, revocation, duplicate/restart/clock behavior and supervised heartbeat. The local publisher is enabled and basic ticks verified by user request; historical "disabled" statements are stale, but the full gate remains open.
- [ ] Questionnaire/doctor thumbnails/avatars/ratings, sanitized previews, scan/read capacity, encrypted temporary/storage/backup lifecycle and restore/retention/release controls remain separate.
- [ ] Cross-device themes, refund policy/provider execution, public site/commerce/mobile/tenants, CI and optional dashboards remain deferred. Managed medical-term lifecycle is tracked in stage3 above.

## Working rules

- Read AI_BOOT/CODEX_RULES, then this queue and the relevant plan/module. Completed tasks and old next-action wording are reports, not new execution instructions.
- Retain the approved Velzon/CKEditor/File Manager, patient article URLs, EN/Farsi direction and published-version/translation/privacy contracts. Settled product decisions and source references are in the content report; do not reopen them by default.
- Preserve unrelated dirty/untracked work, credentials, immutable history and protected accounts. No reset/reseed, manual clean/paid/published shortcuts or fabricated clinical review.
- Use isolated UID33 synthetic test data/storage/environment/cache; keep real WordPress intake private and limit it to content. Never restore its dump into the application database, weaken admission guards or replay accepted MySQL writers.
- Database/Compose/build operations follow standing operator ownership unless explicitly delegated for the concrete operation. A new dependency/schema/route/design choice needs its actual missing authorization; retain existing approvals. Documentation changes authorize no runtime/data operation or external publication.
- This checkout is `C:\Users\Pain\Desktop\work\checkupino`. Other-PC reset/worker/publisher permissions do not transfer. Keep hazelnut2.0, NebulaNV and unrelated jobs untouched; no general worker or phone tunnel is needed for intake.
- Inspect shared edits using the import plan and [recommendation dependency map](../../../docs/deployment/recommendation-change-impact-2026-11-08.md). Preserve historical receipts and TASK_LOG's150-line layout; update reports and this queue after each verified slice.
