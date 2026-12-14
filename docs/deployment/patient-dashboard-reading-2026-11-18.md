# Patient dashboard: reading, bookmarks and own information

November17 implementation / November18 closeout, Asia/Tehran. User requested the patient dashboard composition and then explicitly approved the [bookmark source and exact development activation](patient-dashboard-reading-proposal-2026-11-17.md). This report supersedes earlier patient-dashboard counter/activity screenshots. Doctor/admin dashboards retain their composition.

## Result

- Removed the four patient summary counters and activity timeline. The right column retains quick access and now holds a compact reservations table: date/time is the reservation link; no medical-files column. The link opens existing `/panel/my/reservations?reservation=<public ULID>`; the backend filters inside the current owner's query and rejects invalid IDs.
- The main column begins with Saved articles, then an eligible personal-suggestion slider when reviewed matching returns actual results, then one slider per published category. All use the retained Velzon FeaturedNFT/marketplace card composition and existing DirectionalSwiper (native controls, keyboard and language direction; no autoplay or new dependency).
- Each section has a representative title and View all. Category/saved/personal archives reuse `/panel/my/articles` with `category_id`, `bookmarked=1` or `recommended=1`. Search/category/tag/paging remain server-owned for the normal/saved library. Personal results remain the existing bounded ephemeral response and cannot be combined with library filters or stored as a marketing list.
- Bookmark controls are available on dashboard cards, library cards and article detail. They use absolute desired state, not an inversion request, and refresh server state after delivery. No optimistic false success, password/reason/confirmation chain or browser-local bookmark substitute.
- The welcome header opens My information. It reuses the current owner's display-name editor and health summary/editor, with existing ownership, revision, audit, recent-password and uncertain-delivery safeguards. Email/phone are displayed from the own identity; private credentials and identity-edit permissions are not broadened. Health is fetched only after opening the modal. Closing without saving preserves carousel state and does not refetch the summary. Health writes disable modal closing while in flight; successful name/health saves refresh dashboard reads.
- The questionnaire prefill was also moved onto the sanctioned `useAdminAuth` hook after the quality ratchet identified its earlier direct store subscription. The guard itself was not changed; prefill/edit/account-change behavior still passes.

## Bookmark persistence and activation

Only `2026_11_17_000001_create_patient_article_bookmarks_table.php` was migrated as www-data on the inspected original `checkupino` app / MySQL database. The source and exact development activation were approved before execution; no other migration was run.

`patient_article_bookmarks` contains owner/article foreign keys, timestamps, a unique owner/article index and an owner/update index. Native MySQL FK targets and the unique index were inspected. Empty-only rollback refuses populated rows; preserve the table/history when rolling back application code. Membership is bounded1000 per owner. APIs have current pure-patient authority, catalog/owner coordination, private/no-store responses and transactional metadata-only audit. Archived/draft content is not admitted into visible archives; an owner may remove an already saved archived entry. Source tests prove late audit failure rolls membership back.

Migration verification: one new migration row, exactly the intended columns/FK targets, empty bookmark table and unchanged selected business-table counts. These are count/schema checks, not full protected-row fingerprints. No live bookmark, profile or health save, seed/reset, credential replacement, worker/scanner activation or queued-job processing was performed. Ordinary isolated browser login/logout used only the established synthetic patient.

`RECOMMENDATION_RULES_ENABLED` and `PATIENT_RECOMMENDATIONS_ENABLED` remain false; recommendation tables were not migrated. Category browsing and saved articles work independently. Personal matching still requires the existing clinical-review and separate activation gates; adding its dashboard placement does not manufacture reviewed criteria.

## WordPress/filter boundary

- Category identities and translated labels come from published taxonomy APIs. There are no hardcoded category names, WordPress IDs or assumptions that imported categories are diagnoses.
- `patientArticleArchive()` centralizes filter links. The query parser, API adapter and published reader form the mapping boundary. Categories/tags remain separate and bilingual, with existing stable local public IDs and English SEO slugs.
- A later WordPress importer can map its source taxonomy/article identities onto those stable records, or deliberately adapt the mapping contract. It must preserve article identities referenced by bookmarks/history and must not infer clinical approval from imported tags. No importer, bulk import, source-mapping schema or content reseed was added here.

## Verification

- Isolated UID33/network-none/read-only PHP source gate: **41 tests /437 assertions**, including bookmark ownership, guest/role/stale authority, idempotence, draft/archive/search/category/paging, audit rollback, missing schema, populated rollback and reservation owner filtering, plus affected published-reader/recommendation regression. Runner: `scripts/demo/test-patient-dashboard.ps1`.
- Frontend: **115 tests in9 files** (dashboard/library/profile/health/booking/recommendations and questionnaire/auth regression). Saved-state changes, archive filters, removed blocks, EN/Farsi labels, owner mismatch, modal open/close and no automatic health fetch/save pass.
- TypeScript, affected lint, formatting, PHP Pint and unchanged quality ratchets pass. Production Vite build succeeds; existing template Sass deprecations remain.
- A separate candidate was built under ignored `.local/phone-demo/dashboard-candidate-2026-11-17`. It was published into the already-running phone preview by copying new assets and replacing index last, retaining previous index and old hashed assets. No tunnel/preview restart or normal static-admin recreation occurred. Both local/public HTML and public JavaScript matched that candidate (HTTP200). The final close-without-refetch correction also builds successfully under `.local/phone-demo/dashboard-candidate-2026-11-18`; it has not been published after the preview stopped, and will be included automatically in the next preview-helper rebuild.
- Native Chrome verified synthetic login, English desktop geometry, the actual slider, absence of counters/activity/medical column, and information-modal open/health-edit availability/close. The native run stopped before accepting the category-archive click after the modal's refetch. The unnecessary close-triggered full-dashboard refetch was removed and a source regression asserts no second profile read on ordinary close; only actual saves refresh it. Pointer timing/instant-scroll diagnostics were also prepared. The subsequent native attempt could not start because the tunnel and preview had stopped. **Full native EN/Farsi desktop/mobile and archive-click acceptance is still open.** Failed local evidence and screenshots are retained; no claimed four-cohort pass.

Final source receipt: `patient-dashboard-source-2026-11-18.json` binds49 files (`dff03b3d5c0f76a3f5d829deb3452932446175db79649d3b6bf5f648dc6343e3`). It records115 UI and41/437 backend checks and the final unserved build; this is not full native or positive live-write acceptance.

Local evidence: `patient-dashboard-bookmarks-before-2026-11-17.json`, `patient-dashboard-bookmarks-activation-2026-11-17.json`, `patient-dashboard-preview-2026-11-17.json`, source receipt and browser artifacts in ignored `docs/deployment/evidence/`. Prior accepted MySQL receipts are retained, not overwritten or replayed. Shared article reader/AuditLogger and the migration set changed, so their historical source bindings must not be claimed as fresh proof of this candidate.

## Resume / deployment

At closeout, cloudflared and Node preview were no longer running and `restore.json` was absent: the temporary settings had been restored. The bookmark migration remains applied. Normal `localhost:3000` still uses its existing static image; the source update is not automatically a Docker image rebuild.

For phone access, follow [phone-demo steps](phone-demo-2026-11-08.md): start cloudflared over the supported VPN/TUN route, keep its terminal open, then run the preview helper with the **new** generated URL. The helper rebuilds current source and temporarily admits only that hostname. Do not reuse a stopped quick-tunnel URL or reset/reseed anything.

Once READY, finish `node scripts/demo/verify-patient-dashboard-browser.mjs` against the current active preview; it derives the current quick-tunnel hostname, uses a separate Chrome profile, blocks business API writes and creates unique evidence. Diagnose any remaining archive actionability issue; do not weaken the hit-target checks. Personally attended bookmark/profile/health saves and real MySQL bookmark contention remain separate acceptance.

For the normal local static admin, the operator retains Docker build/Compose ownership:

```powershell
docker compose --project-name checkupino_prod --env-file .env.production --file docker-compose.prod.yml config --quiet
if ($LASTEXITCODE -ne 0) { throw 'Admin configuration failed.' }
docker compose --project-name checkupino_prod --env-file .env.production --file docker-compose.prod.yml build admin
if ($LASTEXITCODE -ne 0) { throw 'Admin build failed.' }
docker compose --project-name checkupino_prod --env-file .env.production --file docker-compose.prod.yml up -d --no-deps --no-build --pull never admin
```

These update only static admin. Do not restart helpers or change backend sockets/flags. Operational UI rollback can restore the prior preview index (with its retained assets) or prior static-admin candidate; keep the additive bookmark table, existing content and audit history.

## November18 requested health-summary layout

PatientHealth now gives both editor and summary a full-width row. The summary appears first from the desktop breakpoint and last on mobile, keeping mobile editing first. Summary details use existing Bootstrap row-cols:2 on mobile,4 from lg and6 from xxl; no new CSS/dependency or data/write behavior. Existing health/dashboard/profile37 tests and TypeScript pass; affected formatting corrected. The prior49-file source receipt remains historical because PatientHealth changed. Normal static-admin rebuild and responsive served acceptance remain operator/runtime steps.

## November18 local restart and served layout

Under the latest explicit restart request, project/service ownership was verified before starting the existing checkupino db/redis/app/nginx and restarting only the static admin. Four SeaweedFS services were already running and were preserved. The current admin image37c32472 already contains the requested layout; no build was needed or executed. Backend /up, panel /healthz and /panel/ return HTTP200; Laravel MySQL SELECT1 and Redis ping pass as www-data. The served PatientHealth-Du1BDvBd.js contains the full-width ordering and2/4/6-column classes. Scanner/parser/checker/worker remain stopped; no tunnel, recreation, migration, credential change, business save or job consumption. Full native responsive acceptance remains separate.
