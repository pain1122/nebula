# Sapiba blog and Checkupino feature comparison

November 20, 2026, Asia/Tehran. **Proposed scope** is a one-time handoff of the verified article and ACF references to Checkupino. Use Checkupino for subsequent editorial and rule changes. If the same material will still be edited in WordPress, review occasional export diffs by source ID.

## Feature comparison

| Feature | Sapiba WordPress | Checkupino | Suggested scope |
| --- | --- | --- | --- |
| Article content and editing | WordPress titles, slugs and bodies, with Elementor supplying some text and layout. | Native EN/Farsi article versions, full draft Preview, English slugs and whole-language fallback. The 796 imported Farsi articles are held drafts. | Edit and publish through the ordinary native workflow. Keep source IDs and fingerprints for provenance. |
| Taxonomy, SEO and general reading | Categories and tags organize posts. Hospital `cats` selects a separate reading list. The received blog metadata has no explicit Yoast title, description or canonical values in the imported cohort. | Versioned category hierarchy and tags, bilingual rich descriptions and SEO fields, patient search and filters, related reading by tag or category, and patient-owned bookmarks. | Keep taxonomy and SEO editing native. Retain original relationships and populate SEO fields from actual editorial values. |
| Shared ACF recommendations | The patient-profile theme independently adds article IDs from each applicable options list. | The recommendation code uses typed health facts, rule versions and exact published article versions. It supports independent doctor review and owner-only suggestions. | Use the verified ACF mappings as review material. Author approved equivalents through the native workflow when the publication and clinical gates are met. |
| Per-patient assignments | The theme adds IDs from each user's `articles` metadata to the shared suggestions. | The current article path supports patient bookmarks and health-rule suggestions. | Add assignment controls to patient creation and editing as deferred native work in CURRENT_TASK 4e. Legacy assignment records were outside the export. |
| Hospital reading, advice and links | Hospital `cats` supplies a second reading list, excluding articles already selected. Advice and custom links come from separate hospital fields. | Native categories support general discovery. The reviewed article recommendation path has no hospital-configured reading source. | Defer hospital-specific behavior. Hospital settings, ownership and article memberships were outside the exports. |
| Screenings and legacy presentation | A separate set of 137 ACF-backed screening records has its own eligibility and card fields. Some articles also reference Elementor widgets, images or shortcode features. | The verified mapping covers native article bodies and recommendation targets. The native media and publication workflow has its own review requirements. | Keep screenings, thumbnails, unadmitted media and shortcode behavior deferred. Preserve the recorded holds. |

[Source theme findings](wordpress-theme-mapping-2026-11-19.md) · [Corpus coverage](wordpress-corpus-patterns-2026-11-19.md#taxonomy-and-recommendation-evidence) · [Verified bulk import](wordpress-sapiba-bulk-2026-11-20.md#verified-after-apply) · [Native library](patient-article-library-2026-11-01.md#delivered-behavior) · [Native recommendation implementation](recommendation-source-completed-2026-11-18.md#delivered-scope-and-reports)

## Exact ACF coverage

All 49 exported option rows reconcile with the fixed pilot plan. Nine populated lists point to **11 distinct articles**, each already bound to an exact Checkupino draft version. The 785 bulk drafts have zero references in these shared lists. The selected per-post metadata had no additional recommendation mappings. Each finding applies to the received export scope.

| ACF option | WordPress post IDs | Native condition | Review state |
| --- | --- | --- | --- |
| `blood_pressure` | 20295 | `conditions` contains `condition.hypertension` | Freshness required |
| `diabetes` | 20634 | `conditions` contains `condition.diabetes` | Freshness required |
| `blood_fat` | 20743 | `conditions` contains `condition.hyperlipidemia` | Freshness required |
| `addiction` | 21162 | `smoking = yes` | Freshness required |
| `physical_activity` | 21220, 22832 | `low_activity = yes` | Freshness required |
| `stress` | 21323 | `stress = yes` | Freshness required |
| `sex_men` | 23799 | `gender = male` | Definition passes the native parser |
| `sex_women` | 22204, 23839 | `gender = female` | Definition passes the native parser |
| `pregnancy` | 24288 | `pregnancy = yes` in the updated mapping | See [profile field alignment](#profile-field-alignment) |
| `alcohol`, `hereditary` | Empty | `alcohol = yes`, `family_history = yes` | No source targets |

The source condition and lifestyle branches treat any truthy value as positive, including a legacy unknown value. Native matching requires explicit qualifying facts. Preserve independent list matching and deduplication by article. The native patient surface caps suggestions at six and orders them by reviewed rule priority, so list length and order may differ. Article health references are editorial metadata. Native recommendation criteria and targets belong to the separate rule record. [Mapping evidence](wordpress-recommendation-full-preview-2026-11-19.md#source-rule-semantics-and-unresolved-cases) · [Patient suggestion service](../../app/Services/Recommendations/PatientRecommendationService.php)

## Where synchronization should stop

1. Reuse the existing 11-reference mapping and exact draft links. Two candidate definitions cover three articles. Six groups covering seven articles need an explicit freshness policy. Keep the pregnancy reference for later review and leave the empty groups unconfigured. Apply publication and independent clinical review through the existing native processes, with reviewed criteria, supporting sources and localized explanations.
2. Keep future article, taxonomy and rule edits in Checkupino. If WordPress remains an editorial source, use a read-only diff of the relevant content, terms and ACF memberships. Exact repeats need no action. Flag source changes for review, preserve native edits, and treat missing export rows as observations. Any approved change to a rule's article targets goes through review of the exact published versions.
3. The existing dry-run planner classifies article and taxonomy changes. The attended live writer creates native drafts and terms and supports exact replay. Review any future update scope using the existing source bindings and ordinary editor. Keep background synchronization and WordPress write-back deferred.

The read-only check found catalog revision 855, 798 articles, 45 categories and two queued jobs. Only the two pre-existing articles have published versions. Both recommendation flags are off and the six recommendation tables are absent from this database. The comparison reused `plan-v3`, the pilot native receipt and the bulk acceptance receipt. Live checks were limited to container status, catalog counts, recommendation configuration and schema, and the queue count. [Planner](../../scripts/content/wordpress/pilot.mjs) · [Attended persistence](wordpress-pilot-persistence-source-2026-11-20.md#sapiba-article-import)

## Native rule review packet

The operator requested the suggestion conversion first and deferred the legacy shortcode and plugin rendering decisions. The private `.local/wordpress-import/sapiba-acf-rule-review-2026-11-20/converted-rules.json` provides eight mapped rule groups for review. Each includes its exact target IDs, original Farsi article titles, and draft English and Farsi rule titles and explanations. Two gender definitions parse as written. Six groups retain typed condition templates pending approved freshness limits. The pregnancy reference and two empty groups remain recorded without candidate rules.

The original smoking question includes both cigarettes and hookah, as does the native prompt. The activity question explicitly asks about low activity. Both facts retain their positive meanings. For the three condition groups, the current offline mapper takes one freshness limit for the shared `conditions` field. Native authoring supports a limit on each condition. Review intended populations, limitations, supporting sources, and priority before submitting any rule. [Native mapper](../../app/Services/Content/Import/WordPressArticleRecommendationMap.php) · [Native rule content](../../app/Services/Recommendations/RecommendationContent.php)

At revision 855 all 11 live working versions and import bindings matched their pilot IDs, content and source fingerprints, and publication holds. Every target has a shortcode hold. Both recommendation flags remain off and the rule table is absent. In five software-only evaluator checks, male selected post 23799, female selected 22204 and 23839, and missing, unknown and declined selected zero. Native authoring requires published target versions. Activation requires independent clinical review. The private packet SHA-256 is `46fa6e87b681c523cff01631e23e901ebdde69240cdbe74403372974a72eb84c`.

## Profile field alignment

The follow-up review compared all 11 shared article selectors in the legacy patient profile and self-care templates with the patient form. Hypertension, diabetes and high blood lipids map to existing reported condition IDs. Smoking or hookah use, alcohol, low activity, stress and family history already have independent native fields. The men's and women's reading lists use the existing gender selection. Pregnancy is the sole missing field and sole dependent input in these selectors. The legacy form shows it for Female and the article list requires an explicit yes. The separate screening criteria are outside this alignment.

The Checkupino health editor and summary show pregnancy only for Female, in English and Farsi. An unsaved answer survives a temporary change of selection in the editor. Saving a different or unanswered gender removes the pregnancy answer from the current profile and preserves it in older encrypted snapshots. The API checks the effective gender in the save transaction. The rule editor and evaluator support the same status field and enforce Female applicability when evaluating it.

The opt-in mapping `wordpress-article-lists-2026-11-20.2` retains post 24288 under `pregnancy = yes` and preserves the other ten groups exactly. The 49 option rows, all 11 article targets and the prior pilot plan and review hashes were verified. The source lists supply no freshness limits. The two gender definitions remain candidate definitions, seven dated groups remain pending the existing native freshness requirement, and two lists are empty. This packet is review-only and all article publication holds are in force. The private `.local/wordpress-import/sapiba-acf-field-alignment-2026-11-20/plan.json` has SHA-256 `22eb82832b6110182709ff3c054b2cf06b185db55f7853d03f489dccb06636aa`.

The isolated patient API passed 12 cases and 145 assertions. The pure predicate and mapping suites passed 92 cases and 260 assertions. The focused panel suites passed 29 cases in English and Farsi, with type and format checks passing. The optional fact fits the existing encrypted payload. The API and panel need compatible code before any live pregnancy save. The running backend bind-mounts the source, and the served panel has not been rebuilt for this change.

## Recommendation-only verification

The operator deferred article and plugin work and continued recommendation matching. The native predicate evaluator passed 18 synthetic cases covering all nine populated lists and all 11 exact WordPress IDs, including both gender lists, each dated group, Female applicability for pregnancy, and the union of multiple matches. Missing, unknown, declined and explicit negative answers produced no dated matches. Positive answers for the two empty lists selected no articles.

The same-day limit was used only in the dated software fixtures. The review data preserve the missing source limits and use the two original gender definitions as written. The package also carries draft EN/Farsi explanations for all nine groups, including pregnancy. The tests measured the selected ID set before patient-facing ranking and publication checks. The private `.local/wordpress-import/sapiba-recommendation-matching-2026-11-20/verification.json` has SHA-256 `e034d39c96abd86c6e8f33ccfcdc3b7890e518ec683d8c599f459461d85b3c9d`.

## 30-day answer confirmation

The operator selected a rolling interval of 30 days after each successful confirmation. The initial November 20 interface used a dialog. As of November 22, the dashboard, suggestions archive and article sidebar offer an English or Farsi inline review when confirmation is due. The patient opens it to see the saved condition, smoking, low activity, stress and applicable pregnancy answers. Patients can confirm, open the health editor, or skip. Pregnancy is shown only for Female. If a health edit or answer confirmation requires the current password, the field appears inline.

The owner-only health update validates the reviewed snapshot revision and records the confirmation timestamp in the encrypted health snapshot. The answers retain their assertion dates. Repeated confirmation during the current window returns the existing snapshot. At 30 days the confirmation expires, and the affected rules wait for the next explicit confirmation. The existing native review and publication gates apply to the mapped rule definitions.

Mapping `wordpress-article-lists-2026-11-20.3` carries forward all 11 original article links and predicates. Seven definitions require confirmation and have no per-rule age cutoff. The gender definitions use their prior criteria, and two lists are empty. The private `.local/wordpress-import/sapiba-answer-confirmation-2026-11-20/plan.json` has SHA-256 `312d883a57cfaf73f16fb277b5192c93840539c0c1a43acc91a5738a33104bb2`.

The initial implementation passed 94 native recommendation tests, 23 mapping tests and 46 focused frontend tests, plus type and style checks. The native flow accepted a confirmed answer at 29 days, 23 hours, 59 minutes and 59 seconds and requested a new confirmation at exactly 30 days. The tests verified that confirmation preserves the original answers and provenance in the existing encrypted snapshot.

The November 22 inline update passed 93 isolated PHP tests and 56 focused frontend tests. On local panel `e5401e32`, Chrome verified the collapsed review, on-demand answer display, inline password prompt and suggestions archive from a signed-in synthetic session. The browser simulated overdue answers and the password requirement at 1440 px in English and 390 px in Farsi. The running API returned a separate 43,200-second password confirmation receipt. The evidence is `.local/wordpress-import/health-confirmation-2026-11-22/browser.json`.

## 60-day answer confirmation

The December 4 update uses a rolling 60 days from each successful confirmation. The existing confirmation timestamps determine when each patient's answers are due. An early repeat returns the current confirmation, and a confirmation once due starts the next 60-day window.

A signed-in patient can review the saved answers and confirm that they still apply without entering a password again. The confirmation endpoint accepts the reviewed revision, catalog version and explicit confirmation. The first December 4 release applied this change to confirmation. Twenty-five PHP tests and 48 frontend tests verified the two exact cutoffs, stale and cross-owner rejection, and the English and Farsi review flow.

The first rollout used VPS app image `10ff591f` and panel `5a3ff2ec`. Its route check verified the 60-day duration and patient authentication for confirmation. The previous app settings and public panel configuration are backed up in `/opt/checkupino-preview/updates/health-answer-review-2026-12-04/before`.

## Dashboard recommendations

The production demo patient's confirmed profile had zero saved answers. The nine active rules returned insufficient information, and the dashboard hid the recommendation section. For You now links to the health form when it needs more information. A successful health save from the dashboard refreshes its recommendation results.

The December 4 follow-up lets signed-in patients save their own health information without entering their password again. Health saves use the existing revision check, explicit confirmation and encrypted snapshot. Tests covered missing answers in English and Farsi and matched cards after saving from My Information. All 59 focused frontend tests and 25 PHP tests passed.

VPS app `0ea2a7cd` and panel `761baf9d` serve the follow-up. The deployment verified patient authentication for saves and confirmations and the 60-day interval. The preceding app settings and panel configuration are backed up in `/opt/checkupino-preview/updates/patient-health-entry-2026-12-04/before`.

## Rule review inputs for the nine populated lists

Prepared November 21, 2026, Asia/Tehran. The private `.local/wordpress-import/sapiba-rule-review-inputs-2026-11-21/review.json` carries forward the nine exact definitions, the original 11 links, and the draft English and Farsi explanations. It adds bilingual audience and limitation text based on the actual selector for each group, plus candidate reference links for an independent reviewer. The ACF export and mapped identities remain the evidence for eligibility and membership. The references cover educational topics for the review.

| ACF list | WordPress post IDs | Candidate reference material |
| --- | --- | --- |
| `blood_pressure` | 20295 | [WHO hypertension](https://www.who.int/news-room/fact-sheets/detail/hypertension) |
| `diabetes` | 20634 | [WHO diabetes](https://www.who.int/news-room/fact-sheets/detail/diabetes) |
| `blood_fat` | 20743 | [NHLBI blood cholesterol](https://www.nhlbi.nih.gov/health/blood-cholesterol) · [NHLBI high blood triglycerides](https://www.nhlbi.nih.gov/health/high-blood-triglycerides) |
| `addiction` | 21162 | [NCI cigarette smoking and quitting](https://www.cancer.gov/about-cancer/causes-prevention/risk/tobacco/cessation-fact-sheet) · [CDC hookahs](https://www.cdc.gov/tobacco/other-tobacco-products/hookahs.html) |
| `physical_activity` | 21220, 22832 | [WHO physical activity](https://www.who.int/news-room/fact-sheets/detail/physical-activity) |
| `stress` | 21323 | [WHO stress](https://www.who.int/news-room/questions-and-answers/item/stress) |
| `sex_men` | 23799 | [MedlinePlus men's health](https://medlineplus.gov/menshealth.html) |
| `sex_women` | 22204, 23839 | [MedlinePlus women's health](https://medlineplus.gov/womenshealth.html) · [NHLBI women and heart disease](https://www.nhlbi.nih.gov/health/coronary-heart-disease/women) |
| `pregnancy` | 24288 | [MedlinePlus pregnancy](https://medlineplus.gov/pregnancy.html) · [MedlinePlus childbirth](https://medlineplus.gov/childbirth.html) |

The native parser accepted all nine definitions. A read-only MySQL check matched the 11 exact draft IDs, version IDs and content hashes at revision 855. The recommendation table was absent, both flags were off, and two jobs were queued. Each target remains a draft. The packet's SHA-256 is `761f603a32e686c4552dc197fbd56c0f1d9f2996127c9443a2df23123b181217`.

Priority was left open in the initial packet. The shared option lists supply membership, and Checkupino uses rule priority to choose up to six results. The combined software example can match ten articles. Independent review must accept the supporting sources, audience, limitations and exact published article versions. Apply the existing authorization and activation sequence in [CURRENT_TASK](../../CURRENT_TASK.md#active-path-for-sapiba-suggestions).

## Equal-priority authoring rehearsal

The November 21 authoring candidates propose priority `0` for each of the nine populated lists, using the native editor default. The inherited selectors and all 11 source links were checked against the review inputs. Age, weight and height bounds belong to the separate screening rules. For tied priorities, Checkupino orders rules by their native public IDs and displays up to six articles. The live ordering will depend on the IDs assigned at authoring. [Native editor](../../frontend/src/pages/Recommendations/RuleEditor.tsx) · [Patient suggestion service](../../app/Services/Recommendations/PatientRecommendationService.php)

One isolated SQLite rehearsal passed 129 assertions. It used the nine actual proposed definitions and bilingual fields with 11 synthetic published targets and a test reviewer. The native routes saved, reviewed and published the fixture rules. The combined profile had ten matching articles after confirmation and received the same six in English and Farsi. The actual authoring packet stays in review with the exact real draft IDs. Independent clinical review and live authoring remain separate. The private `.local/wordpress-import/sapiba-recommendation-candidates-2026-11-21/authoring-review.json` has SHA-256 `812beead7d5927aa01da313871ef3d05ad515c8173304eb057b99a1a37ecd847`.

## Operator-selected display order

The active review packet orders pregnancy at `10`, cigarette or hookah use at `9`, high blood lipids at `8`, high blood pressure at `7`, diabetes at `6`, stress at `5`, both gender lists at `3`, and low physical activity at `2`. The numbers order articles after rule matching. The nine definitions, rolling 30-day confirmation and 11 exact links carry forward from the prior packet.

Applying the order to the verified synthetic match sets produced the first six groups in the list above for the profile with all ten matches. The women's and activity lists fall outside the six-result limit in that case. For the male test profile with all applicable answers, the first five are cigarette or hookah use, lipids, blood pressure, diabetes and stress, followed by the men's list. The verified projection is recorded in `.local/wordpress-import/sapiba-recommendation-candidates-2026-11-21/operator-priority-review.json` with SHA-256 `15c8af631b64a80a4311aacf37d4b2f19d3b93b112f0d264319e5f9c983d11a4`. The original equal-priority rehearsal remains the native workflow test. Independent review and live authoring remain pending.

## Native authoring preflight

The November 21 read-only preflight ran the native content validator against all nine exact rule payloads. Each reached the published-target check and returned `409`. All 11 linked articles matched their recorded native draft IDs, version IDs and hashes, and all 11 have publication holds. Authoring availability returned `503`. Both recommendation flags were off, all six recommendation tables were absent, and the catalog remained at revision 855 with two queued jobs. [Target validation](../../app/Services/Recommendations/RecommendationContent.php) · [Authoring availability](../../app/Services/Recommendations/RecommendationAuthority.php)

The current rules are staged in the private packet. The operator chose publication of the 11 linked articles. The read-only receipt `.local/wordpress-import/sapiba-recommendation-candidates-2026-11-21/native-authoring-preflight.json` has SHA-256 `6cb88eb852f945cf1f640a5e8d73a267bb0f512f4c9f7b23884407667803c1b2`.

## Linked article publication blockers

All 11 linked drafts have flipbook or slider shortcode holds. Nine also have unadmitted inline images, accounting for 100 occurrences in the fixed plan. Post 23839 has an additional hold for a legacy stylesheet link. The ordinary Publish action checks the holds on the import binding, and an ordinary edit preserves them. The operator accepted the stored drafts with these legacy elements deferred for development publication. [Source comparison](wordpress-source-comparison-2026-11-19.md#per-article-matrix) · [Native publication guard](../../app/Services/Content/ArticleEditorial.php)

## Attended development publication

The private `.local/wordpress-import/sapiba-linked-publication-2026-11-21/publish.php` runner verified the accepted priority packet and source bindings, the local development environment and the original admin's authority. The operator authenticated at the terminal. The runner saved the rollback snapshot and performed the ordinary editorial actions in one transaction with a temporary hold exception confined to the 11 exact versions. The isolated test passed 18 assertions for exact-version publication, hold restoration and rollback after a later conflict.

Publication completed at 00:51 Asia/Tehran on November 21. The catalog moved from revision 855 to 888. All 11 published version IDs, content hashes, article publication audits and recorded import holds matched. The two-job fingerprint matched the rollback snapshot. The catalog now has 13 published articles out of 798. All nine recommendation payloads pass the native content validator with these exact published targets. The recommendation table is absent and both flags are still off.

The private directory contains `published-20261120-212111-90d7658b.json`, `rollback-before-20261120-212111-90d7658b.json` and the verified `verification.json`. The verification SHA-256 is `65db4a9baf224057d8517cd5e81b0ea3ae0377c271e05d53710d67a1a855be50`.

## Staff authoring setup

After the [development library publication](wordpress-sapiba-bulk-2026-11-20.md#development-library-publication), all nine draft payloads passed native validation against the same 11 published targets. The rebuilt development panel is healthy. The bulk publication makes the 785 articles available as general reading. The received ACF lists link to the 11 pilot articles.

The read-only check found the six recommendation tables absent, both flags off and Laravel config uncached. The only pending migration for this step is `2026_11_05_000001_create_recommendation_rule_tables.php` with SHA-256 `5859edb7e919416617c1b8ea47fb286ccbf4ecdd6e3a99be77f96c21dee89036`. After operator authorization, run that migration by path in `checkupino_app` and set `RECOMMENDATION_RULES_ENABLED=true` in the development environment. Patient matching stays off through independent review.

The private `.local/wordpress-import/sapiba-recommendation-candidates-2026-11-21/save-drafts.php` runner has a read-only `--check` and an attended `--save-drafts` mode. The writer uses existing native authoring and verifies all nine draft versions and their 11 pinned target rows before committing. Restore the previous authoring flag to take the editor offline while keeping the drafts.

## Root-admin rule authoring

The operator selected root-admin-only management and a single current record for each rule. The development database has no recommendation tables. The unapplied migration now creates only `recommendation_rules`. The original six-table source and disposable acceptance belong to the historical baseline at `4d437a6a`. The earlier attended authoring runner belongs to that baseline.

The root-admin editor saves the rule's conditions, article links, bilingual copy, priority and Enabled setting in the current row. Enabled defaults off in the form. The existing application audit records each successful save. The row's edit counter rejects stale submissions. Native rules keep their published article references and the imported conditions, including the 30-day confirmation and Female dependency for pregnancy.

The isolated source checks passed 83 PHP tests and 268 assertions, plus 52 panel tests, including the 11 recorded article specimens. A read-only check on the development database verified the nine payloads and all 11 published article references. Both flags are off and article catalog revision 3243 still has 798 published articles and the original two-job fingerprint.

Development migration, panel rollout and live rule saves still require operator authorization. The nine mapped rules and their 11 article links are the first authoring scope. Patient matching stays a separate activation step. [Current task](../../CURRENT_TASK.md#active-path-for-sapiba-suggestions)

## Sapiba recommendation import

The one-time script reads the accepted priority packet and validates the nine native rule payloads against all 11 exact published article IDs, version IDs and hashes. The apply mode authenticates through the existing author's account credentials and saves the new rules disabled through native rule authoring in one transaction. Repeating the command keeps exact matches and their enabled state. An edited rule with a matching slug stops the import. [Script](../../scripts/content/wordpress/apply-sapiba-recommendations.php)

```powershell
docker exec --user 33:33 --workdir /var/www checkupino_app php scripts/content/wordpress/apply-sapiba-recommendations.php --check
```

After the operator applies the one-table migration and enables authoring in development, run the attended mode with an active root-admin account.

```powershell
docker exec --interactive --tty --user 33:33 --workdir /var/www checkupino_app php scripts/content/wordpress/apply-sapiba-recommendations.php --apply
```

The isolated acceptance used the 11 real Checkupino article snapshots from the accepted rollback file and reproduced the verified published pointers. Test users and health answers were synthetic. The native flow created nine disabled rules, replayed them with zero additional writes and rolled back every rule when the ninth audit failed. The patient endpoints returned the expected six articles in English and Farsi and excluded the article being read. The seven dated rules stopped matching at exactly 30 days and resumed after confirmation. Female-only pregnancy, the activity pair and missing answers matched the mapped behavior. Three tests and 210 assertions passed. The development preflight remained read-only. The private acceptance receipt is under `.local/wordpress-import/sapiba-recommendation-candidates-2026-11-21/one-table-acceptance/verification.json`.

## Development authoring rollout

The operator authorized item 13 on November 21, 2026, Asia/Tehran. The one-table migration ran in batch 9 and the development `RECOMMENDATION_RULES_ENABLED` flag is on. The rebuilt admin panel is healthy on `checkupino-admin:sapiba-authoring-dev-2026-11-21` at `sha256:1b89f7643bca318bca4449edcecd5ea82e2ab16c6964b9d7b06062c20b754eb3`. The backend health and panel route returned 200. The anonymous rule API returned 401.

The previous panel is retained as `checkupino-admin:before-sapiba-authoring-2026-11-21`. The prior authoring flag and release state are recorded in `.local/wordpress-import/sapiba-recommendation-candidates-2026-11-21/deployment-2026-11-21-a8cfd91c/`.

The root admin authenticated in the attended terminal and saved all nine rules disabled. The import exited successfully. The read-only verification matched the reported nine rule IDs, their exact content hashes, all 11 published article links and a successful root-admin audit event for each rule. The development library still has 798 published articles at revision 3243, with the original two-job fingerprint. Patient matching is off. The private `verification.json` in the rollout directory has SHA-256 `a091e09a390e255119a195b43491a1e450d263ebb6bc62a3a3c86432b4cb62ad`.

## Main local patient matching

The operator explicitly activated personal matching in the main local app. The root admin used native authoring to enable all nine exact Sapiba rules. The development `PATIENT_RECOMMENDATIONS_ENABLED` flag is on. The dashboard now keeps Suggested for you available when confirmation is due and opens the existing confirmation dialog. The corrected panel is healthy on `sha256:794781602244a71e57d1658a77fd54e8958c63e95a48e0c55f5da9cb169b767c`. The previous panel is retained as `checkupino-admin:before-sapiba-matching-2026-11-21`.

The original synthetic patient’s signed-in dashboard returned the men’s preventive health article and opened the confirmation prompt in English and Farsi. The read-only evaluator found that its saved low activity adds the two exact activity articles after explicit confirmation. The test left the confirmation due so the operator can complete it. All 38 focused frontend tests and TypeScript passed. The 798-article catalog, 11 rule links and two-job fingerprint match the prior evidence. The activation and served verification receipts are in `.local/main-sapiba-matching-2026-11-21-ea7e5245/`.
