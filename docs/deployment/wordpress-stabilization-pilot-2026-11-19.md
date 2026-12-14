# WordPress eleven-article stabilization pilot

November 19, 2026, Asia/Tehran. CURRENT_TASK4f; source-only milestone, with no import applied.

New-chat clarification: the11 are real external WordPress SQL articles; only test health profiles/sync changes/bindings are synthetic. The user confirmed that their purpose is one-to-one source/target comparison and discovering repeatable patterns for the remaining corpus. Before freezing persistence/apply design, complete the comparison matrix and remaining-pattern classification described in [the current handoff](wordpress-import-handoff-2026-11-19.md). Accepted code/test/evidence below is unchanged; its original closeout is retained, with later documentation bound by a separate handoff receipt.

## Result and scope

The user selected the eleven articles referenced by the existing recommendation lists to stabilize mapping and synchronization before committing to a larger import. The reusable converter/planner now processes that exact pilot against a read-only snapshot of the current application catalog.

| Before | After this slice |
| --- | --- |
| Received SQL/theme/image intake and accepted long-body readers, without a reusable content synchronization plan | Versioned eleven-article profile, bounded literal-result reader, normalized content/provenance and deterministic source/target conflict planning |
| Private recommendation examples separate from the new converter | All eleven converted bodies pass ordinary ArticleContent/stored reads; eight exact software recommendation selections and client Preview/readers pass against these converted bodies |
| No durable import/checkpoint writer | Still no writer, binding rows, schema, live draft, publication or background sync; those require the next concrete persistence/apply package |

Actual read-only plan: **11 article candidates +4 categories =15 new identities**, zero existing-target slug collisions and zero draft-content holds. This is eligibility in a dry-run, not authorization to write. All11 retain publication holds for unconverted legacy shortcodes;9 also have deferred inline images. The source body text is preserved, never truncated. The other4,439 exported post/screening rows remain outside the pilot; a title-review flag is not a deletion decision.

Backend and panel health return HTTP200. Nine existing services run after the user's backend recovery; scanner/parser/checker/workers remain stopped. Catalog revision/entity hashes and the two queued-job payload fingerprints match before/after. The live catalog still contains2 articles and3 terms. No patient tables were read and no live writer/job was invoked.

## Mapping contract

- Fixed pilot IDs:20295,20634,20743,21162,21220,21323,22204,22832,23799,23839,24288. The versioned profile is `scripts/content/wordpress/pilot-profile.json`; no full-corpus or screening-rule conversion is claimed.
- Identity is `(source instance, entity kind, source ID)`, independent of title/slug. Valid target-compatible English slugs are retained; other slugs get deterministic `wp-post-ID`, `wp-category-ID` or `wp-tag-ID` values, with the original retained privately.
- Actual language is Farsi. No invented English translation or author account is created. Source author IDs, original timestamps/URLs/slugs, all92 selected metadata rows, taxonomy fingerprints and recommendation-list memberships remain private provenance.
- The four actual linked categories are `heart`, `healthy-lifestyle`, `women` and `metabolism`. Hierarchies/relationships remain explicit; category/tag labels do not become clinical assertions. There are no linked tags in this pilot.
- Source GMT timestamps remain UTC. `Atlantic/Azores` remains source provenance; dates are not relabelled as Tehran. Terms have no source modification clock, so a later semantic term change is held for review rather than automatically accepted.
- Article headings/lists/emphasis and safe links use the existing article allowlist. Scripts/events are inert or removed, unsupported elements are recorded, shortcodes remain inert text and image references are retained in a deferred manifest. No WordPress PHP/SQL/shortcode execution, external fetch, media admission or clean verdict occurs.
- No explicit SEO title/description/canonical fields are present in the received selected metadata. Target SEO fields remain empty. Empty Yoast focus-keyword/synonym values and primary-category metadata are preserved, not invented or used to override actual term links. Elementor metadata is retained as provenance, not executed as an alternate renderer.

## Recommendation correctness

The converter extracts the complete11 source repeater lists and passes them to the existing versioned mapper/evaluator. It preserves independent-list union/deduplication and exact source IDs. The normalized pilot does not create or repoint a live recommendation rule.

The eight exact cases are `female_no_conditions`, `female_diabetes`, `male_low_activity`, `female_all`, `male_all`, `missing`, `unknown` and `stale_female_all`. Pregnancy article24288 is never selected by a guessed predicate. Missing/unknown/stale facts return no matches. The existing software fixtures use an explicitly invented30-day freshness window only to exercise mechanics; this is not imported clinical policy.

Source gaps remain unchanged: **6 lists need explicit freshness,2 lists are empty,2 gender lists are software candidates and1 pregnancy list is unsupported**. Every source plan retains `activation_eligible:false`. The137 screening predicates and actual clinical review/activation remain separate.

## Synchronization contract and acceptance

Canonical source/profile/transform hashes are distinct from the accepted target content hash, version and complete observed target-state fingerprint. Local text, slug, publication, review-state or retirement changes cannot be silently overwritten. Matching slugs never establish ownership.

Focused source tests: **41 passed**. Actual-pilot software scenarios: **11 passed**:

1. Exact repeat:15 unchanged; no content/version intent.
2. Partial-commit simulation:5 unchanged,10 new; no duplicate identities.
3. One newer source-body change:1 new-draft update,14 unchanged; existing publication preserved and recommendation review flagged.
4. One local edit:1 conflict,14 unchanged.
5. Changed content at an equal source clock:1 held.
6. Changed content at an older source clock:1 held.
7. Source category rename without a source clock: category and dependent article held; no update.
8. Mapping-profile revision:15 held.
9. Missing source article:1 missing binding reported, no delete/archive.
10. Unbound target category slug collision: category conflicted and dependent article held.
11. Incomplete eleven-post input: normalization refused.

Additional focused tests cover duplicate source slugs, renamed-slug collisions, missing/cyclic ancestors, tag-parent rejection, changed target lifecycle without a content-version change, missing repeater data, candidate integrity and SQL expressions/truncation/unsupported escapes. Input reading is bounded to128MiB/file,8MiB/row and100,000 rows; it accepts only the supplied literal result projections. The known mislabeled bare term projection is explicit. Source fingerprints are checked again before private plan output.

Bindings/commits in these scenarios are **synthetic software fixtures**. Durable checkpoint transactions, real concurrent writers, audit atomicity and ambiguous-delivery recovery have not been proven by them.

PHP contract execution uses the existing pinned local image, network disabled, read-only source/vendor mounts, UID33, dropped capabilities and bounded memory/processes. All11 bodies preserve visible text through ordinary preparation, stable sanitization and stored reads. Eight exact recommendation cases pass. The focused client gate passes **6 tests**, including all11 converted bodies through the real Preview component, English-to-Farsi fallback and patient/reviewer HTML readers. This is source/component acceptance, not a served imported draft or browser deployment acceptance.

## Files and evidence

| Files | Responsibility |
| --- | --- |
| `scripts/content/wordpress/result-reader.mjs` | Bounded data-only SQL-result parsing and source receipts; never a SQL executor |
| `scripts/content/wordpress/pilot-profile.json`, `pilot.mjs` | Fixed mapping profile, normalization, identities/hashes and pure synchronization planning |
| `scripts/content/wordpress/prepare-pilot.mjs` | Read supplied exports; select only the pilot; generate private plan and preview input |
| `scripts/content/wordpress/snapshot-catalog.php`, `snapshot-catalog.mjs` | UID33 read-only transaction against the exact existing backend; no bodies/patient fields/queue processing |
| `scripts/content/wordpress/pilot.test.mjs`, `verify-pilot.mjs`, `validate-pilot.php` | Synthetic guards, actual-pilot simulations and isolated ordinary-content/evaluator acceptance |

No product route, panel composition, application writer, dependency, environment flag, database schema or deployment changed in this slice. The earlier body-policy source changes remain separately documented; they were not reimplemented here.

Private evidence root: `.local/wordpress-import/stabilization-pilot-2026-11-19/`:

- `target-before-v2.json`, `target-after.json`: matching catalog/queue fingerprints; the initial older snapshot is retained too.
- `plan-v3/plan.json`, `plan-v3/preview-input.json`: current source/target-bound plan and normalized bodies. Earlier `plan-v1`/`plan-v2` are superseded private iterations, retained unchanged.
- `verification-v1/verification.json`, `sync-cases.json`, `recommendations.json`, `article-contract.json`: accepted source bindings, actual-pilot scenarios and isolated PHP output.
- `verification-v1/client-specimens.json`, `frontend-preview.txt`: ordinary PHP result projected into the existing explicit client-specimen contract; all6 tests pass.
- `closeout.json`: final source/evidence bindings, runtime preservation and documentation/checklist validation.

Exports, theme, image bundles and `.local` receipts remain excluded from Git/build context. Never restore the WordPress SQL into the application database.

## Reproduction and next slice

Run from the project root with existing Node/frontend dependencies, PHP vendor dependencies, the accepted local image and the backend available for the read-only snapshot. These commands create new private artifacts only; they start no existing service or worker:

```powershell
$taskPilot = '.local/wordpress-import/pilot-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
node --test scripts/content/wordpress/pilot.test.mjs
if ($LASTEXITCODE -ne 0) { throw 'Pilot source gate failed.' }
node scripts/content/wordpress/snapshot-catalog.mjs "$taskPilot/target.json"
if ($LASTEXITCODE -ne 0) { throw 'Read-only snapshot failed.' }
node --max-old-space-size=512 scripts/content/wordpress/prepare-pilot.mjs "$taskPilot/target.json" "$taskPilot/plan"
if ($LASTEXITCODE -ne 0) { throw 'Pilot planning failed.' }
node --max-old-space-size=512 scripts/content/wordpress/verify-pilot.mjs "$taskPilot/target.json" "$taskPilot/plan" "$taskPilot/verification"
if ($LASTEXITCODE -ne 0) { throw 'Pilot verification failed; preserve partial evidence.' }
```

Next: prepare the concrete minimum source-binding/run/item-checkpoint contract and ordinary actor/writer policy for this eleven-article pilot. Bind exact plan/source/profile/target fingerprints; commit article version, audit, binding and checkpoint together, then reconcile uncertain delivery through reads. Keep source changes as drafts and never automatically retarget published recommendations or delete missing source records. Plan taxonomy-clock handling explicitly and preserve unresolved media/shortcode holds.

No persistence migration or apply is included in the user's stabilization instruction. Obtain its actual missing schema/apply approval after that proposal is reviewable, then prove native MySQL long-body/term/history/concurrency/rollback and durable retry/resume in the operator-owned disposable environment. Retain a deployed rollback candidate with the new long-body readers before any long live write. Only after the apply gate should an ordinary pilot draft appear in the existing served Velzon Preview dialog. Bulk import, background synchronization, thumbnails and clinical activation remain later gates.
