# Completed recommendation source and MySQL work

Recorded November 18, 2026 (Asia/Tehran), during CURRENT_TASK cleanup. This is a completed-task ledger, not a clinical approval or deployment record. The user deferred section5 clinical review/activation and section6 rehearsal behind WordPress import. [CURRENT_TASK](../../CURRENT_TASK.md) is the execution authority; next-action instructions in older source handoffs are historical while this priority applies.

## Delivered scope and reports

- Bounded typed evaluator, fixed health vocabulary/units/freshness/unknown handling, immutable rule/version/review/reviewer persistence and article target bindings.
- Approved staff author/reviewer/publisher controls, independent designated verified-doctor review model, owner-only personal suggestions and separate disabled activation flags. No source fixture constitutes clinical approval.
- [Source report](recommendation-rules-source-2026-11-07.md): backend158/1118 and affected frontend117 plus quality gates at that checkpoint.
- [Catalog MySQL report](recommendation-mysql-catalog-2026-11-07.md):8 forced contention cases, DDL/empty rollback, immutable history/audit checks and verified disposable cleanup.
- [Cross-module report](recommendation-mysql-cross-module-2026-11-08.md):16 actual interleavings, five native FK refusals, expiry/health/review-replacement and rollback checks; offline20/155, unchanged31 admission guards and verified cleanup.
- [Publication handoff](recommendation-handoff-2026-11-08.md) and [dependency/conflict map](recommendation-change-impact-2026-11-08.md) preserve implementation boundaries and source publication history.

No checks were rerun in this documentation slice. Source receipts are immutable historical evidence; shared article/dashboard changes mean their old bindings do not establish acceptance for a new candidate. The original-app recommendation schema/flags/clinical grants and full served flows were not accepted by these source/MySQL gates. Inspect runtime before any separately authorized activation; never replay accepted writers.

## Completed section5 checklist moved from CURRENT_TASK

- [x] Prepare the bounded [contract](recommendation-rules-proposal-2026-11-05.md): fixed fields/catalog, units, freshness, unknown/none/declined/cleared states, exclusion logic, sources, explanations and exact versions. Articles are implemented; checkup/self-care adapters remain rejected pending their own contracts.
- [x] Record explicit user approval of the six-table source schema, three canonical panel routes/retained controls and existing-role reviewer model. Admin/root author and publish; explicitly designated active verified doctors independently review; author and reviewer must differ. No reviewer grant or clinical rule is seeded.
- [x] Implement additive persistence and empty-only rollback; immutable draft/review/withdrawal history, exact target/hash/publication bindings, fresh authority, scoped reviewer image delivery, atomic metadata-only audit and idempotent actions.
- [x] Implement owner-only deterministic matching, disabled independently from authoring. Missing/stale/cleared/unknown facts do not become negative facts; unknown exclusions block matches. General article reading remains independent. Patient results are ephemeral and do not enter URLs, business history, logs or notifications.
- [x] Wire the approved EN/Farsi rule editor, reviewer/publication controls, root designation controls, fixed synthetic predicate preview, version/review metadata and patient sidebar. Save/Cancel share one fieldset action row. Source tests are not served/browser acceptance.
- [x] Complete and record the current focused source/affected-article regression:158 tests/1,118 assertions; frontend5 files/117 tests, TypeScript and affected quality gates. The linked report retains the interrupted run, clock correction and exact-review withdrawal hardening. No served acceptance or actual clinical review is claimed.
- [x] Prepare the first eight-case MySQL schema/catalog package, exact52-file source binding/preflight and unchanged admission guard (31 checks). Harness fixture and assignment-refusal expectations are corrected and retained in the linked report.
- [x] Accept all8 forced MySQL catalog interleavings on fresh MySQL8.0.46/repeatable-read, migration/empty rollback and exact versions/reviews/audits/catalog invariants. Failed fixture/authority expectations are corrected and retained; original sources/runtime and test sentinel preserved. The accepted writer is closed to replay.
- [x] Verify operator-owned removal of the exact disposable MySQL container/network and zero project members; all accepted source bindings still match. Nine normal services remain running, helpers stopped, main flagsfalse/schemaabsent/jobs2 and HTTP/MySQL/Redis checks pass.
- [x] Prepare the separate remaining MySQL package: fixed16 real interleavings plus negative-link/expiry/health/replacement protocols, separate runner/evidence and135-file source proof. Offline20/155, syntax/style/preflight and31 admission checks pass. Existing pins/guards and the accepted eight-case writer are unchanged.
- [x] Verify operator-started disposable health/isolation/empty schema and execute the prepared cross-module package once. All16 actual waits pass on MySQL8.0.46/repeatable-read; source/runtime/queue preservation verified. No failed native attempt or replay.
- [x] Verify invalid rule-version, article-version and reviewer/grant-owner foreign-key bindings are rejected; preserve canonical JSON and immutable history.
- [x] Verify article publication/archive racing with rule review/publication and patient recommendation reads; prevent mixed or obsolete target versions.
- [x] Verify owner health saves/clears racing with recommendation reads, including missing/stale information; keep results current, owner-only and out of logs.
- [x] Verify account/role/verified-profile changes, designation expiry/revocation and exact review withdrawal/replacement racing with clinical actions or matching. Check the affected atomic-audit/stale-delivery paths without repeating completed catalog cases.
- [x] Accept this separate package:16 real interleavings plus five FK refusals, canonical JSON, populated rollback refusal, expiry/health-state and exact review replacement checks. [Evidence and limits](recommendation-mysql-cross-module-2026-11-08.md).
- [x] Verify operator cleanup of the exact disposable container/network, zero project container/network members and all142 unchanged accepted source hashes. Immutable cleanup receipt recorded; this test lifecycle is closed. No durable volume/live project operation.

## Still open, deferred and retained in CURRENT_TASK

Actual clinical review of intended rules and target content; exact live schema/flags/deployment/rollback authorization; ordinary served author/reviewer/publication/withdrawal and owner-suggestion acceptance; integrated four-role demo freeze. Importing legacy ACF values can preserve or map criteria, but does not complete any of these gates or implicitly enable personal matching.
