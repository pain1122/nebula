# Patient dashboard reading and bookmarks

Approved by user: source and exact development activation. The single-table migration is applied and verified; see [November18 delivery/remaining acceptance](patient-dashboard-reading-2026-11-18.md). Do not request the same approval again.

The user's November17 direction authorizes the patient layout: remove the four counters/activity feed; place a compact reservation table in the right column with date links and no medical-files column; use the main column for saved articles and category sliders; provide meaningful headings/View all archives; open own profile/health editing from the welcome header. Doctor/admin dashboards stay intact. Reuse Velzon's FeaturedNFT carousel composition and DirectionalSwiper, without demo data or new dependencies.

## Existing URLs, adaptable category mapping

No new canonical panel URL: archives use `/panel/my/articles?category_id=<public ULID>` and `/panel/my/articles?bookmarked=1`; reservation links use existing `/panel/my/reservations?reservation=<public ULID>` with a bounded exact owner filter. Profile editing stays in an on-demand modal, reusing own name/health controls. No health values enter URLs. Category rows and labels come from published taxonomy APIs, not imported WordPress IDs/names. WordPress import/mapping is a later source adapter; existing local stable identities remain the UI contract. Category browsing does not claim health-based personalization; reviewed matching remains separately disabled until its activation gates pass.

## Concrete source/schema request

New migration `database/migrations/2026_11_17_000001_create_patient_article_bookmarks_table.php` creates only `patient_article_bookmarks`:

- `id`: bigint primary key.
- `user_id`: existing users foreign key, restricted deletion.
- `article_id`: existing articles foreign key, restricted deletion.
- `created_at`, `updated_at`: timestamps.
- Unique `(user_id, article_id)` and index `(user_id, updated_at)`.

No backfill/seed/reset, existing table changes, private health values or externally supplied owner ID. Empty-only down refuses populated bookmarks. Operational rollback disables bookmark controls by retaining the source/old candidate; never drop populated history.

Patient-only GET `/api/my/article-bookmarks` returns only the caller's saved article IDs (bounded1000). PUT `/api/my/article-bookmarks/:articleId` carries only absolute `saved: true|false`, so repeated deliveries are idempotent. A fresh account/pure-patient check, article catalog and owner locks, published/archive eligibility, CSRF/session rules and transactional metadata audit remain behind the controls. Removal can clear an owned archived bookmark; no newly visible archived/draft title/image is returned. Failure rolls back both membership and audit. No password/reason/confirmation dialog for bookmarking.

Existing published reader adds only `bookmarked=1`, joined to the current authenticated owner; all language/fallback/archive/media rules remain. Bookmark controls and archives use real server state; no localStorage substitutes or fake saved examples. Missing schema fails closed for bookmarks while normal reading still works.

## Activation boundary

Source and isolated tests require the new migration authority. If authorized together, the exact development activation after successful checks is only:

```powershell
docker exec --user www-data checkupino_app php artisan migrate --force --path=database/migrations/2026_11_17_000001_create_patient_article_bookmarks_table.php
```

First verify existing article tables, absent/new migration status, current source and no unrelated pending migration execution; inspect the same state afterward. No Compose/build, reset, dependency install, recommendation migration/flag/reviewer grant, scanner/worker or queued-job execution. No actual bookmark/profile/health save without a separately scoped synthetic acceptance; the user may exercise ordinary client controls.

Verify source privacy/ownership/draft/archive/duplicate/remove/audit rollback, archive parsing/search/page behavior, patient dashboard and EN/Farsi responsive/manual modal boundaries. Existing source-bound recommendation/MySQL receipts remain historical if shared article/AuditLogger sources change; use a separate source test runner/evidence, never overwrite old accepted receipts or replay old writers. Real MySQL bookmark contention and served phone interactions remain separate evidence gates.

`AI_BOOT.md` requires explicit authorization when "a migration is needed but is not explicitly authorized". This proposal supplies the exact additive schema and optional development activation for one decision. The user's requested dashboard composition and existing archive URLs do not need another design approval.
