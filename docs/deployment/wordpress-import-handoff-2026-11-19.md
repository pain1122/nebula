# WordPress import handoff - November 19, 2026

Subsequent work completed the [per-ID comparison](wordpress-source-comparison-2026-11-19.md), [corpus coverage](wordpress-corpus-patterns-2026-11-19.md), [six-post mapping checks](wordpress-body-mapping-samples-2026-11-19.md) and [approved persistence source implementation](wordpress-pilot-persistence-source-2026-11-20.md). CURRENT_TASK 4f resumes with the operator-owned native MySQL gate. The original closeout and handoff receipt continue to bind the historical checkpoint.

Prepared for the user's next GPT-6.2 Sol session. Workspace: `C:\Users\Pain\Desktop\work\checkupino`; Windows PowerShell5.1; Asia/Tehran. Model selection is performed by the user, not by a repository change.

## Agreed goal

The eleven pilot articles are **real WordPress posts from the user's exported external database**, not synthetic article fixtures. They were selected because existing ACF recommendation lists reference their source IDs. Synthetic data is limited to software test health profiles, simulated source/local edits and simulated future target bindings.

Compare each source post's content, metadata, taxonomies and recommendation references with its Checkupino representation. Establish traceable, versioned conversion patterns, then determine which patterns cover the remaining corpus and which require additional mapping. Preserve source identity and content meaning; report unsupported cases rather than guessing or silently dropping them.

One-to-one means each source article can be traced to its converted representation. It does not require a target column for every obsolete WordPress field. Unmapped fields remain source provenance or explicit holds. Source publication is not authority to publish locally.

The pilot's recommendation links come from **shared ACF option lists referencing article IDs**, not solely from each post's individual metadata. Do not invent per-post criteria or assume this eleven-article pattern covers all other posts. General article import/discovery is independent of personal-rule activation.

## Stable accepted checkpoint

See [the pilot acceptance](wordpress-stabilization-pilot-2026-11-19.md) and [body-policy acceptance](article-body-policy-2026-11-19.md).

- 41 focused source tests;11 actual-input synchronization scenarios;11 ordinary ArticleContent/stored reads;8 exact software recommendation cases;6 client tests covering all11 full Preview/patient/reviewer bodies pass.
- Earlier body-policy source gate remains accepted: PHP133/1,026, frontend120 and28 previous-code value/hash comparisons. Article bounds250,000 UTF16 units/1,000,000 UTF8 bytes per language;4MiB draft/translations JSON. Questionnaires are unchanged; retain compatible readers and rollback before long live writes.
- The real target dry-run finds11 article candidates +4 categories as new, with no current slug collisions. No binding row or draft was saved. All11 have legacy-shortcode publication holds;9 also defer inline images.
- Before/after read-only observations match2 existing articles,3 terms and2 queued jobs, including catalog revision/entity and job payload fingerprints. Last observed backend/panel HTTP200 and nine existing services running after user recovery. Runtime must be reinspected next session; this is a dated checkpoint, not a current health claim.
- No import, new schema, live writer, recommendation activation, worker/scanner startup or job consumption occurred.
- Handoff verification rechecked all28 accepted code/dependency hashes,5 source-export hashes and all recorded evidence hashes: no mismatches. Documentation is being updated after the original closeout; its historical document hashes are not expected to match the new handoff revision.

The closed private receipt is `.local/wordpress-import/stabilization-pilot-2026-11-19/closeout.json`. Retain it unchanged. Its accepted plan is `plan-v3/`; verification is `verification-v1/`, including ordinary article bodies and exact scenario output. Earlier private plan iterations are retained and superseded, not overwritten. The separate `handoff-record-2026-11-19.json` in that same private root binds these documentation changes to the original closeout.

## Source and working files

All incoming material stays private and excluded from Git/build context. Existing SQL files at the project root are data-only SELECT-result exports; do not execute/restore their SQL.

| Source | Purpose |
| --- | --- |
| `public-content.sql`, `content-metadata.sql` | Original post rows, bodies and selected metadata;4,450 exported content rows include4,313 published posts and137 screenings |
| `article-terms.sql`, `content-term-links.sql` | Source category/tag identities, hierarchy and post relationships; known bare term projection has an incorrect table label that the bounded reader handles explicitly |
| `recommendation-options.sql` | Complete11 shared ACF repeater lists and exact referenced article IDs |
| Four inventory exports, `media-attachments.sql`, `media-metadata.sql` | Received field/type/catalog/media inventories; no repeated hosting export is currently needed |
| `profile_sapiba/`, `profile_sapiba.zip` | Statically inspected theme; real selectors are in patient_profile/self-care/screenings, not only functions.php. Never execute the supplied theme or expose unrelated credentials |
| `wordpress-profile-images.zip`, `wordpress-main-images.zip` |104 exact curated image files verified/decoded privately; no real scan or application admission is implied |

Source prefix: `viqmRz74I_`. Source timezone: `Atlantic/Azores`; GMT columns remain UTC. The received Farsi posts have no invented English translation. A1,634-title review flag is not proof of unwanted content and never authorizes deletion. The4,439 exported rows outside the pilot include the separate137-screening scope; do not call all of them ordinary blog posts.

| Implementation | Responsibility |
| --- | --- |
| `scripts/content/wordpress/result-reader.mjs` | Bounded literal result parsing and source fingerprinting; no SQL execution |
| `scripts/content/wordpress/pilot-profile.json`, `pilot.mjs` | Fixed eleven-article profile, content/term normalization, source identity/hash/state/conflict/dependency planning |
| `scripts/content/wordpress/prepare-pilot.mjs` | Real received-source selection and new private plan/preview artifacts |
| `scripts/content/wordpress/snapshot-catalog.php`, `snapshot-catalog.mjs` | Exact-app UID33 read-only catalog/queue fingerprint snapshot; no patient fields or jobs processed |
| `scripts/content/wordpress/pilot.test.mjs`, `verify-pilot.mjs`, `validate-pilot.php` | Focused guards, real-input sync simulations and network-none ordinary content/evaluator checks |
| `app/Services/Content/Import/` | Existing versioned recommendation mapper and private full-text preparation |
| `frontend/src/test/ArticleBodyPolicy.test.tsx` | Existing explicit eleven-body Preview/reader specimen gate |

Keep the fixed pilot as the regression anchor. Add a separate bounded corpus-pattern inspection/profile where needed; do not silently expand the pilot, discard its checks or reinterpret its acceptance as whole-corpus coverage.

## Next execution order

1. Read `AI_BOOT.md`, `CODEX_RULES.md`, `CURRENT_TASK.md`, the top of `docs/ai-context/CONTINUE_PROMPT.md`, this handoff and the admin-panel module. Inspect the dirty worktree and running containers read-only; preserve all unrelated work and jobs. Do not start helpers automatically.
2. Reuse the accepted private plan and ordinary-contract output to produce a per-source-ID comparison/mapping matrix: original content/title/metadata/terms/recommendation references -> normalized draft/ordinary prepared content; retained data, intentional transformations, deferred fields and loss/unsupported flags. Existing full-body/source/client acceptance need not be rerun unchanged merely to generate a report.
3. Inspect the **already received remaining corpus** using bounded data-only reads. Group body/metadata/taxonomy/recommendation shapes, count current mapping coverage and select representative exceptions. Separate ordinary posts from screenings and title-review flags. Determine whether any other recommendation mechanism is actually evidenced; absence of a source rule must not generate a guessed rule. Do not request a full database, execute old PHP or import rows to perform this analysis.
4. Extend/test only demonstrated missing conversion patterns under explicit mapping versions. Retain exact source IDs, whole-language fallback and unresolved shortcode/image/clinical holds. Ask for decisive content/semantic choices when evidence cannot resolve them; routine source inspection remains authorized.
5. Once patterns and exceptions are concrete, prepare the minimum binding/run/item-checkpoint and ordinary actor/writer policy. Bind source/profile/plan/target fingerprints; preserve history/bookmarks/publication; atomically commit draft, audit, binding and checkpoint; reconcile ambiguous delivery through reads. Obtain any actually missing source-schema/dependency/apply approval after this proposal is reviewable.
6. After authorization, prove native MySQL transactions/concurrency/long-body/history/rollback and durable resume in the operator-owned disposable environment. Then accept a small ordinary draft batch in the existing served Velzon Preview before any publication. Bulk/background sync, thumbnails and clinical activation remain later gates.

This source-comparison/corpus-pattern prerequisite is now explicit in CURRENT_TASK4f. Its completed pure pilot planning is retained; it does not justify freezing a universal persistence/import design before inspecting the remaining patterns.

## Guardrails and open decisions

- User retains Docker Compose/build/long-install/database lifecycle ownership unless specifically delegated. Existing backend recovery is not migration/import/reset permission. Read-only inspection and the already scoped isolated source checks are separate.
- No reset/reseed, credential/key replacement, source SQL restore, manual clean/published shortcuts, general worker or unrelated-job processing. Leave hazelnut2.0, NebulaNV and protected accounts untouched.
- Preserve Velzon React18/Bootstrap, CKEditor/File Manager, existing canonical routes and EN/Farsi boundaries. No new UI or route is needed for the comparison/pattern report.
- Six populated recommendation lists still lack explicit freshness; two are empty; pregnancy is unsupported. Invented30-day test fixtures confer no clinical policy. The137 screening predicates remain separate. Sections5/6 stay required/deferred.
- Term changes have no source clock and remain held for review. Missing export rows never imply deletion/archive. Local edits or lifecycle changes cause conflicts; source changes become new drafts without automatically retargeting published rules.
- Keep dirty/untracked work and immutable private evidence. TASK_LOG remains exactly150 lines: append only to the existing line containing `October13 exact profile URLs approved`, never print the huge line. Documentation updates do not authorize runtime operations or a Git push.
- Ask only for genuinely unresolved decisive choices. Do not reopen the already agreed external-SQL origin, eleven-article calibration scope, full-article preview priority or deferred thumbnails.

## Paste-ready resume prompt

```text
Continue Checkupino at C:\Users\Pain\Desktop\work\checkupino (Windows PowerShell, Asia/Tehran).

Read AI_BOOT.md, CODEX_RULES.md, CURRENT_TASK.md, the latest CONTINUE_PROMPT handoff and docs/deployment/wordpress-import-handoff-2026-11-19.md; use the relevant admin-panel module. Preserve the dirty/untracked worktree and TASK_LOG's150-line layout.

Our goal is repeatable WordPress content/recommendation conversion. The11 pilot articles are real posts from the received external SQL exports, not synthetic articles. Compare each source article's content, metadata, terms and shared ACF recommendation references with its Checkupino representation, then identify covered/additional patterns across the remaining received corpus. Only software test health profiles and simulated sync edits/bindings are synthetic. Do not assume every article uses the same recommendation mechanism.

The accepted source checkpoint passes41 guard tests,11 sync scenarios,8 exact recommendation cases and ordinary validation/client Preview checks for all11 articles. No live import or activation occurred. Reuse plan-v3/verification-v1 and the immutable closeout plus later handoff receipt under .local/wordpress-import/stabilization-pilot-2026-11-19/.

Start with read-only container/source/evidence sanity. Next produce the one-to-one mapping matrix and bounded remaining-corpus pattern/coverage report; preserve the fixed pilot. Then propose missing mappings and the minimum binding/run/checkpoint/writer contract before schema/apply work.

No bulk apply, SQL restore, migration/reset/reseed, credential replacement, worker/scanner activation or unrelated-job consumption. I retain Compose/build/database lifecycle ownership unless specifically delegated. Preserve source identities/history/bookmarks, Velzon/CKEditor/File Manager and EN/Farsi. Thumbnails and sections5/6 remain deferred; clinical freshness/pregnancy and shortcode/media holds stay explicit. Continue small verified source slices, keep docs synchronized and ask only for decisive unresolved choices.
```
