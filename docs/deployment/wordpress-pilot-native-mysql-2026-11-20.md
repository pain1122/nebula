# WordPress pilot native MySQL acceptance

November 20, 2026, Asia/Tehran. All seven operator-run cases passed on disposable MySQL 8.0.46 under REPEATABLE-READ at 17:01:58 Tehran. The [draft persistence source checkpoint](wordpress-pilot-persistence-source-2026-11-20.md) and the fixed pilot receipts remain the baseline.

The accepted private receipt is `.local/wordpress-import/native-import-mysql-1795181480100/acceptance.json`, SHA-256 `d67519c015090256f60bb1aceccc0dfee4f35c7c089bb37ecb945c0b9fa2d880`. All 34 source hashes match. The runner's live before/after observations and the follow-up check matched revision 15, two articles, three terms and two queued jobs, including the catalog and queue fingerprints. The live import tables were absent during this gate. The disposable MySQL container was healthy at 17:22 Tehran. The later live receipts are listed in the [Sapiba runbook](wordpress-pilot-persistence-source-2026-11-20.md#sapiba-article-import).

## Accepted operator run

Run from the Checkupino project root in PowerShell. The run uses the two existing pinned images with pull disabled. It owns one dedicated internal Docker network and one empty MySQL 8.0.46 service backed by tmpfs. The PHP client mounts only the source and vendor paths it needs, read-only. The separate synthetic database has its own generated test credential and has no published ports, live storage mounts or other clients. Its data stays in memory until deliberate cleanup.

```powershell
node scripts/content/wordpress/verify-import-mysql.mjs --preflight
node scripts/content/wordpress/verify-import-mysql.mjs --run
```

The second command provisioned the exact disposable service, waited for health and ran the seven cases. The runner refuses to replay an accepted receipt. The test writes use the dedicated empty database. The operator retains the live deployment lifecycle and its migration and apply decisions.

The runner prints the private evidence path under `.local/wordpress-import/native-import-mysql-<timestamp>/`. An `acceptance.json` records native outcomes, observed waits, source hashes and runtime preservation. A `failed.json` records the stage and bounded probe diagnostics. Keep these receipts and the disposable service available while reviewing a failed run.

After reviewing the result, the separate cleanup command checks the exact temporary service, image, network, labels, mounts and absence of the test client before removal.

```powershell
node scripts/content/wordpress/verify-import-mysql.mjs --cleanup
```

## Verified results

| Case | Observed result |
| --- | --- |
| Additive DDL and empty rollback | Three InnoDB tables, the exact unique key sets, seven restricted FKs and the binding shape check. Empty rollback and recreation of the three tables succeed. |
| Competing first delivery and replay | Two PDO connections wait on the real catalog lock. One commits an article, version, audit, binding and checkpoint with 201. The other receives a stale-revision 409. Reconciliation finds the same native public ID and an exact replay changes zero rows. |
| Audit and checkpoint rollback and resume | Two native trigger refusals leave the category, audit history and checkpoint state intact. Both retries create exactly one complete article item each. |
| Local edit and authority contention | An ordinary local edit wins over a waiting replay with a 409. Role removal while a different request waits produces a fresh authority refusal with 403. |
| Dependency and slug conflicts | An unrelated article with the colliding slug and a changed category version each prevent apply. Both refusals preserve the recorded rows. |
| Long bodies, history and holds | Full long Farsi draft preparation, 559,356 bytes of ordinary bilingual stored JSON and the patient reader's complete Farsi fallback from an English request. Prior article versions survive. Direct, composed, scheduled and due publication of the held import are refused. |
| Native constraints and populated rollback | MySQL refuses a missing binding target with 3819, a nonexistent FK with 1452 and deletion of a referenced term with 1451. Populated rollback refuses before any table drop. The unrelated publication, bookmark, job sentinel and selected fixture tables match. |

This gate exercised native transactions through the ordinary PHP writers and readers with synthetic session actors and content fixtures. The [compatible reader pair](wordpress-pilot-reader-retention-2026-11-20.md) is retained and verified. The local panel switch, served Velzon Preview, browser-session behavior, exact live migration and approval for the first live item set remain open.
