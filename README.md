# Checkupino (Nebula)

Checkupino is a medical booking, patient education and health assessment platform. The product panel at `/panel/*` uses Velzon, React, TypeScript, Vite and Bootstrap. Laravel 12 provides the API, session authentication and the retained Blade pages. The application uses MySQL 8 and Redis.

## What is delivered

| Area | Current behavior |
| --- | --- |
| Identity and onboarding | Patient, doctor, admin and root-admin workflows use Spatie role policies. The panel supports session sign-in, guest patient registration and reusable patient invitation links. Authorized staff can record an optional assessment while creating a patient. |
| Patient care | Patients can use bookings, reservations, health questionnaires and authorized medical outcomes. Doctors work from their assigned appointments and share one advised-article list per patient with the other authorized doctors. |
| Health assessment | The panel supports a configurable assessment with conditional questions, encrypted submissions, short answer-based guidance, article rule scoring and saved category references. Date of birth, weight and height feed the existing rule evaluator. |
| Education library | Ordinary articles and the seven Education sections have separate patient navigation. Content uses native Checkupino articles, taxonomies and published versions, with responsive covers, bookmarks, a generated table of contents and related/personalized reading where available. |
| Content administration | Staff can edit article and taxonomy content, bilingual fields and SEO metadata, and work with versioned publication and media flows. Root admin authors recommendation rules. |

Production serves the Laravel backend and compiled panel through Caddy over HTTPS. The December 14 readback confirmed 2,234 published articles, nine enabled recommendation rules and eleven current targets. The assessment schema is installed. The default assessment and scored rule configuration are active in the local demo and remain pending in production. Existing production invitations open the panel while the default is unconfigured. [Source and runtime checkpoints](CURRENT_TASK.md) · [Production operations](docs/deployment/PRODUCTION_OPERATIONS.md)

## Start here

| Goal | Guide |
| --- | --- |
| Set up a fresh development machine or move an existing installation | [Build and deployment manual](docs/deployment/BUILD_AND_DEPLOY.md) |
| Develop and test the panel | [Frontend workspace](frontend/README.md) |
| Understand application and data ownership | [Project map](docs/PROJECT_MAP.md) · [Architecture boundaries](docs/architecture/boundaries.md) |
| Maintain the panel's HTTP contract | [API v1 compatibility](docs/architecture/api-v1-contract.md) |
| Plan a NestJS backend port | [NestJS panel porting guide](docs/architecture/nestjs-panel-port.md) |
| Resume the current work | [Current task](CURRENT_TASK.md) · [Handoff](docs/ai-context/CONTINUE_PROMPT.md) |

## Local development

Use Docker Linux containers with Compose v2. The panel workspace requires Node.js **24.19.0** and npm **11.17.0**. Root Vite builds the retained Blade assets separately. Follow the build manual for installing dependencies, preparing a fresh database and key, or recovering an existing installation. [Supported setup paths](docs/deployment/BUILD_AND_DEPLOY.md)

| Surface | Normal local URL |
| --- | --- |
| Panel login | `http://localhost:3000/panel/login` |
| Panel patient registration | `http://localhost:3000/panel/register` |
| Laravel and backend health | `http://localhost:8080` and `http://localhost:8080/up` |
| Laravel API | `http://localhost:8080/api` |

For frontend work, use the commands below from the repository root with a running development backend. Run one panel server on port 3000. Use the same hostname for the panel and backend so the browser can deliver session and CSRF cookies.

```bash
cd frontend
npm ci
npm run dev
```

`npm run quality` runs the panel's TypeScript, Vitest, lint, formatting and project checks. Laravel tests use synthetic data. The content, health and clinical suites also have dedicated isolated runners for their database and storage requirements. [Frontend checks](frontend/README.md#checks) · [Content tests](scripts/demo/test-patient-dashboard.ps1) · [Recommendation tests](scripts/recommendations/test-source.ps1)

In the development Compose project, Laravel source is mounted at `/var/www`. The separate compiled panel uses a build-time backend URL. Installations own their private environment values, application key, root Blade build, databases and storage. Use the existing-data procedure for a populated database so its records and encryption key stay together. [Existing-data recovery and moves](docs/deployment/BUILD_AND_DEPLOY.md#12-existing-data-backup-move-and-rollback)

## Repository map

- `frontend/` contains the role-based React panel, typed API adapters, English and Farsi locales, and panel tests.
- `app/`, `routes/` and `config/` contain Laravel domain services, API/web endpoints and feature configuration.
- `database/migrations/` contains the schema. `resources/intake/` contains the bundled Health assessment form, guidance and Sapiba score mapping.
- `scripts/content/wordpress/` contains the scoped WordPress inspection, conversion and verification tools. Source exports, article media archives and runtime receipts are private operator inputs.
- `tests/` contains PHP feature/unit tests and synthetic fixtures. `docs/` contains maintained guides and dated acceptance records.

The production signed-in reader/editor checks and default assessment activation are tracked in the active queue. SMS/OTP delivery, hospital HIS integration, and broader scanner, worker and clinical delivery gates are tracked separately. [Open work](CURRENT_TASK.md)
