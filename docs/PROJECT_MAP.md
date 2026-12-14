# Checkupino project map

Reconciled December 14, 2026 (Asia/Tehran). See the [current task](../CURRENT_TASK.md) for active priorities and the [handoff](ai-context/CONTINUE_PROMPT.md) for dated verification.

## Runtime surfaces

| Surface | Source and ownership |
| --- | --- |
| Product UI | `frontend/` uses React 18, TypeScript, Vite, Bootstrap and Velzon. The product ships at `/panel/*`, with role-specific routes and a lazy root-admin toolbox under `/panel/dev/*`. |
| Laravel web | `routes/web.php`, `routes/auth.php`, `routes/admin.php`, `routes/doctor.php` and `resources/views/` retain Blade pages and session endpoints. Root Vite assets build separately into `public/build`. |
| API | `routes/api.php` calls Laravel controllers, Form Requests, policies and services. Existing `/api/*` paths are version 1. Browser auth uses Sanctum cookies and CSRF. External/mobile APIs retain bearer-token endpoints. |
| Local Docker | `docker-compose.yml` runs PHP-FPM with the workspace mounted at `/var/www`, Nginx on 8080, MySQL on 3307 and Redis on 6380 at the host. The separately served local panel uses port 3000. |
| Production | Caddy serves the compiled panel directly and proxies the API and browser session actions to Nginx and the Laravel image. MySQL, Redis and Laravel storage keep their persistent volumes. The standalone admin image in Compose remains available for a separate-origin setup and the loopback preview. |

[Frontend route registry](../frontend/src/panel/registry.ts) · [API v1 contract](architecture/api-v1-contract.md) · [Build guide](deployment/BUILD_AND_DEPLOY.md) · [Production state](deployment/PRODUCTION_OPERATIONS.md#current-vps)

## What to open for each domain

| Domain | Backend entry points | Panel entry points |
| --- | --- | --- |
| Sessions, registration and access | `routes/auth.php`, `MeController`, `PatientAccessLinks`, Spatie roles and active-account policy | `Authentication/`, `modules/checkupino/auth/`, `Routes/AuthProtected.tsx` |
| Profiles, doctors and booking | `PanelProfileController`, `ClinicalAccountController`, `BookingApiController`, scheduling, payment and ownership services | `pages/Users/`, `pages/Booking/`, `modules/checkupino/profiles/` and `booking/` |
| Questionnaires and assessments | `PublicQuestionnaireController`, `QuestionnaireController`, `PatientIntakeController`, `app/Services/Intake/` and `resources/intake/` | `pages/Questionnaire/`, `pages/Administration/IntakeQuestionnaireEditor.tsx`, `pages/Users/ClinicalAccountCreate.tsx` |
| Articles and Education | `PatientArticleController`, article read/write/media services and the scoped WordPress tools | `pages/PatientArticles/`, `pages/EducationalContent/`, `pages/Administration/content/` |
| Recommendations and doctor-assigned reading | `app/Services/Recommendations/`, `PatientArticleAssignments` and `DoctorArticleAssignmentController` | `pages/Recommendations/`, `pages/Booking/DoctorArticleAssignments.tsx`, `pages/DashboardEcommerce/PatientDashboard.tsx` |
| Operational and clinical records | `AuditLogger`, `MarketplaceSettingService`, tenant registry, medical upload, file integrity and outcome services | Staff activity, settings, request, report and medical read surfaces under `frontend/src/pages/` |

Backend class paths are under [controllers](../app/Http/Controllers) and [services](../app/Services). Panel paths are under [frontend source](../frontend/src). [Domain handoffs](ai-context/modules) · [Porting these contracts to NestJS](architecture/nestjs-panel-port.md)

## Data boundaries

- `users` holds account identity and patient lifecycle status. Spatie role tables own `root-admin`, `admin`, `doctor` and `patient` authority. The legacy `users.role` column is gone. `leads` holds anonymous public captures. The default browser session store uses the `sessions` table.
- Native content uses `articles`, `article_versions`, versioned taxonomy and media tables. Published version pointers determine what patients can read. Imported article IDs and receipts support provenance, while native articles are edited and read through ordinary Checkupino paths.
- Bookmarks and advised reading use `patient_article_bookmarks` and `patient_article_assignments`. Each assignment is unique to a patient and article and shared among authorized doctors.
- `questionnaires` stores the optional assessment definition. Ordinary scored questionnaires retain their own question/choice/result tables. The Health assessment writes versioned and encrypted `patient_intake_submissions` with answers, consent and saved category references. Health-profile snapshots and measurement observations are separately encrypted.
- `recommendation_rules` stores the enabled state, revision and content for each root-admin rule. The current schema uses one active rule table. Matching resolves exact published version targets and uses an eligible assessment or the established health-profile fallback as applicable.
- Booking and payments use workplaces, service memberships, working windows, slots, reservations and payment records. Clinical files and reports have their own ownership, integrity, publication and audit boundaries. Tenant, settings and outbox primitives remain separate.

[Schema migrations](../database/migrations) · [Assessment model](../app/Models/PatientIntakeSubmission.php) · [Recommendation model](../app/Models/RecommendationRule.php) · [Architecture boundaries](architecture/boundaries.md)

## Current delivery

The local signed-in assessment check covered both entry paths, saved a completed version 2 assessment, and returned three articles and two saved categories for a synthetic patient. When a default is published, an ordinary session may browse and see the dashboard prompt. An invitation session must complete the assessment before the selected panel route opens. Both paths use the same authenticated panel. The latest form supports date-of-birth and measurement conditions through the existing rule evaluator. [Assessment delivery](../CURRENT_TASK.md#assessment-and-patient-reading-delivery)

Production's December 13 release serves the assessment code and schema with the default form unpublished at the December 14 readback. The library still contains 2,234 published articles with the Education catalog, the nine enabled Sapiba rules and their eleven current links. The language switcher uses `En` and `Fa`, with `en` selecting LTR and `fa` selecting RTL. [Production checkpoint](../CURRENT_TASK.md#production-panel-delivery)

For active work, read [AI_BOOT.md](../AI_BOOT.md), [CODEX_RULES.md](../CODEX_RULES.md) and [CURRENT_TASK.md](../CURRENT_TASK.md) before opening historical evidence. The next local checks cover signed-in patient dashboard and reading workflows and taxonomy and translation editing. The same queue records the later production walkthrough and assessment activation. Read the appropriate domain guide before live operations.
