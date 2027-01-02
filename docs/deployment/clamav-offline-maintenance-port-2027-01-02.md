# Offline ClamAV maintenance port (January 2, 2027)

Base: approved Razavi release source 6010b27397d83ed5f88a4301c1e42acb06bc1486.
Scope: candidate-only operator tooling, no production changes. The approved
NebulaNV source was qualified against an actual private GitHub-delivered 112.8 MB
six-file vendor CVD set using ClamAV 1.5.5. Source port preserves code and tests,
changes relative policy imports for this Laravel repository, and adds the local
48-hour admission gate. No updater CDN call or rerouting of a denied request.

## Impact before editing

| Source/consumer | Decision |
| --- | --- |
| NebulaNV `scripts/security/clamav-maintenance*.mjs`, `clamav-detached-cvd.mjs`, `clamav-publication-status.mjs`, `download-release-asset.mjs`, `packages/config/src/clamav-maintenance.ts` | Port byte-identical except for relative policy imports, usage path and local test directory; preserve original security checks. |
| Checkupino `app/Services/ClamdScanner.php`, `app/Console/Commands/CheckMedicalScanner.php`, `app/Services/Content/Article{Pdf,Media}Eligibility.php` | Existing engine 1.5.4 and 48-hour admission. Preserve application behavior in this candidate tooling slice; a separately qualified 1.5.5 runtime/receipt upgrade must retain the 48-hour rule and historical released records. Do not silently switch the engine or PHP code now. |
| `docker/medical-scan/start.sh`, `clamd.conf`, `freshclam.conf`, `docker-compose.scan.yml` | Current automatic flow calls FreshClam. Leave it untouched and disabled; isolate proof with no network, updater, app credentials, content or worker. Preserve existing medical limits. |
| `.github/workflows/source-quality.yml` | Register new portable focused Node suite before PHP setup; no CI waiver or production deployment. |
| `CURRENT_TASK.md`, existing deployment scanner notes | Link source-only status and separate remaining gates. |

Current advertised daily 28229 versus packaged daily 28224. Five-day-old
definitions fail the stricter application admission rule. Do not mark as current
or publish any PDF based on a successful transport/daemon proof. Actual approved
source acquisition, exact owner trust/key provisioning and version-pinned
runtime admission, crash-safe promotion/rollback and owner-specific rescan
receipts remain independent.

## Implemented and verified

- Port files: `scripts/media/clamav-maintenance/`; exact v2 security behavior,
  Node 24.19.0 (existing hosted CI pin), separate `checkupino-publication-gate.mjs`.
  Generic 6/7-day maintenance age is not medical release policy; the new gate
  requires latest advertised main/daily/bytecode and <=48 hours, and always
  returns maintenanceAccepted=false / activated=false. No DNS retry.
- 73/73 focused tests passed after formatting; Prettier passed on all nine
  ported/new files. Existing CI step registered, hosted run not yet requested.
- Actual downloaded six-file set checked through the Laravel gate at 12:49 UTC:
  daily 28224 versus official 28229, `PUBLICATION_MISMATCH` and
  `CHECKUPINO_48H_FRESHNESS_REQUIRED`, exit 1. This correctly blocks release.
- Actual isolated 1.5.5 daemon using the existing medical `clamd.conf` and the
  exact extracted files independently denied startup: `Virus database is older
  than 2 days!`, exit 1, no OOM. No updater process or network. Container removed.
- `docker-compose.scan-offline-candidate.yml`: read-only candidate mount,
  exact platform digest, no network, no updater, no application/worker, existing
  medical 10 MiB limits and 48-hour native gate. Compose config validation passed.
  The image-ID equivalent native stale rejection passed; Compose startup against
  current definitions remains pending. This is not a production compose overlay.

## Operator sequence (candidate-only)

1. Acquire current official definitions via a supported authorized source. Never
   clear or evade a CDN cooldown or fabricate an acquisition receipt. Export
   `nebula-clamav-bundle-v2` with independent trust and exact acquisition bytes.
2. Deliver the pinned private GitHub release asset using `download-release-asset.mjs`
   and an expected size/digest. Extract only an independently validated bundle
   layout in an owned directory, with no path traversal or link entries; unsigned
   or incomplete assets are not admissible. Verify v2 with pinned independent
   installation trust and replay baseline, and native 1.5.5 verification.
3. Run `node scripts/media/clamav-maintenance/checkupino-publication-gate.mjs <candidate-dir>`.
   Nonzero is a hold. Zero is publication observation only, not authorization.
4. When qualified, separately test the isolated offline candidate configuration
   with current definitions and verify socket, loaded version/hash agreement,
   benign/EICAR, limits, failure and rollback. Preserve the 48-hour policy.
5. Qualify the actual PHP engine pin and editorial receipt rules as a separate
   coordinated release, honoring historical released records and the distinct
   medical worker limits. Stage atomic activation, rollback and owner-specific
   PDF rescan/link validation before enabling production. No current runtime,
   data, release branch or live scanner was changed by this source port.

## PHP version admission slice (planned impact)

| Owner/consumer | Change |
| --- | --- |
| `App\Support\MedicalScannerPolicy` (new), `App\Services\ClamdScanner`, inherited `EditorialPdfScanner` | Centralize exact 1.5.5 current engine, strict native UTC version observation and unchanged 48h/-300s bounds. Preserve all stream limits, checksum/reload comparison, socket restrictions and redacted error. |
| `CheckMedicalScanner` | Require patched verdict and report exact pin; old 1.5.4 cannot pass new probe. |
| `ArticlePdfEligibility::released/freshForRelease` | Existing already-released 1.5.4 receipts stay readable under all existing proof checks; new admission/release requires 1.5.5 and current 48h gate. |
| `ArticleMediaEligibility::blocker`, `ArticleMediaLibrary`, `ArticleMediaReferences`, existing `PatientArticleRead` callers | Preserve existing 1.5.4 historical read checks (including existing age limit), require 1.5.5 for new validation, selection and publication. Preserve existing ownership, policy, byte checks. |
| `ClamdScannerTest`, `MedicalScannerCheckTest`, `ArticleMediaTest`, historical `PatientArticleReadTest` fixture | Update only new-engine fixtures, keep legacy historical reads tested; add downgrade and malformed timestamp rejections. |
| Dedicated Compose candidate / existing `docker-compose.scan.yml`, historical scripts, all deployed pin/config | New offline candidate remains test-only. Historical 1.5.4 runtime and automatic updater remain untouched and disabled; production must switch version, scanner endpoint and accepted bundle together, not run these candidate PHP changes alone. |
| Portable `verify-scanner-version-policy.php` and existing CI workflow | Dependency-free checks of exact PHP owner/eligibility code, and add scoped application tests to isolated CI. No hosted run implied. |

### PHP slice verified locally (candidate only)

- `MedicalScannerPolicy` owns exact current engine 1.5.5 and 48h/+300s limits;
  strict native ctime observation rejects relative/overflowed dates, wrong
  weekday, zero definition version and unsupported engine. `ClamdScanner`
  continues comparing before/after VERSION and exact byte checksum; inherited
  editorial scanner capacity/socket unchanged. The legacy engine cannot pass a
  new probe, scan, PDF admission, or new editorial validation/reference/release.
- `ArticlePdfEligibility::released` retains verified historical 1.5.4 receipts
  (and admits 1.5.5) without changing prior immutable release conditions.
  `freshForRelease` requires 1.5.5 and existing strict age bounds. New imported
  PDF admission rejects the old engine before storage. Image historical reads
  keep their existing age, policy and byte conditions; selection/publication and
  new validation require the current engine. Preserve existing patient read
  fixtures, source identities and historical audit evidence.
- PHP syntax checks passed for all edited/new PHP files; 26 dependency-free
  actual policy/eligibility checks passed in PHP 8.3.6 on Windows. Seven real
  Unix-socket contract tests passed in existing WSL PHP 8.3.6 (synthetic peer,
  actual PHP scanner, full stream identity, clean/infected/blocked verdicts,
  previous-engine, stale/relative-date rejection before bytes, and changed
  VERSION during scan denial). 73/73 maintenance tests still pass. The earlier
  actual 1.5.5 daemon proof and native 48h stale refusal remain valid. No FreshClam
  call, patient bytes, DB, credential, or live scanner used.
- CI includes both portable proofs and focused `ClamdScannerTest`,
  `MedicalScannerCheckTest`, `ArticleMediaTest`; tests have updated fresh
  fixtures and explicit previous-engine rejection. Full Laravel Feature tests
  are not claimed locally: office Windows PHP has no pcntl/Unix transport and
  existing WSL lacks SQLite/GD/intl. Hosted CI remains pending. No dependency
  installation or system configuration was changed.

Production remains blocked on an authorized source for current definitions,
independent signer/installation baseline, current 1.5.5 medical and dedicated
editorial socket proofs, approved exact deployment pin, restart/reload and
atomic rollback acceptance, and a controlled coordinated application+scanner
release. The old automatic FreshClam compose remains untouched/disabled; these
candidate PHP changes must not run against it in production. No PDF publishing.
