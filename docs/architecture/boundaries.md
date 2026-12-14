# Architecture boundaries

Reconciled December 14, 2026 (Asia/Tehran). [Accepted UI and auth decision](../adr/ADR-0001-ui-auth-role-architecture.md) · [Project map](../PROJECT_MAP.md)

## Surface ownership

The Velzon React and Bootstrap panel owns authenticated patient, doctor, admin and root-admin UI under `/panel/*`. The manifest owns role-specific route and menu composition. The lazy root-admin toolbox is an explicit template boundary. The root Blade application continues to own the remaining HTML pages and web auth endpoints. Public SEO and subscription surfaces remain separate work. [Panel registry](../../frontend/src/panel/registry.ts) · [Laravel routes](../../routes/web.php)

English and Farsi own document direction and translations. The panel keeps the approved Velzon controls, existing editor and File Manager, and shared Solar Hijri date inputs. Theme preference is independent of locale. [Frontend workspace](../../frontend/README.md)

## Authentication and authorization

Browser sessions use Sanctum and CSRF. Login, signup and patient invitation sign-in use their own HTTP endpoints with a shared actor lookup. External API bearer-token flows have server-owned expiry and revocation. Route presentation in React does not grant authorization. Backend policies use Spatie relationships and active account state for each role and ownership boundary. [Auth context](../ai-context/modules/auth.md) · [API v1 compatibility](api-v1-contract.md)

Sensitive changes apply recent password confirmation where the route or service requires it. Preserve transactional, allowlisted audits for protected writes and recent-version or revision checks on concurrent editing. The user-facing reason requirement follows the operation, including account-state and access changes, essential record actions and bulk operations. Routine editing may still write version and audit history. [Recent password guard](../../app/Http/Middleware/EnsureRecentPasswordConfirmation.php) · [Authorization and audit decisions](../ai-context/modules/admin-panel.md#taxonomy-and-translation-editor)

## Domain and data ownership

- The panel submits choices and displays results. Laravel owns validation, private reads and writes, schedules, payment and booking decisions, content and taxonomy versions, and the rule matcher. Server-side booking eligibility uses the active doctor workplace and service membership with an authoritative slot and price.
- Users, leads, assessments, health profiles and reservations are distinct records. Intake and health-history payloads are encrypted. A patient owns the health record. Staff onboarding and doctor access have explicit delegation boundaries.
- WordPress import tooling reconciles provenance and maps content into native Checkupino articles, terms and versions. Runtime article readers choose published versions and serve authorized media. Recommendation targets reference native articles. The patient and Education libraries have distinct reader routes.
- Configuration and the deployed database determine what is available. Production has the assessment schema. The default published assessment and scored rule configuration remain pending at the current checkpoint.

[Project map](../PROJECT_MAP.md) · [Current production state](../../CURRENT_TASK.md#production-panel-delivery)

## Backend replacement

A NestJS port can retain the panel and existing HTTP paths. Preserve database, storage, session, role, audit, and public ID contracts across each transition. Build parity tests before changing the production route owner. [NestJS panel porting guide](nestjs-panel-port.md)
