# API v1 Compatibility Contract

Reconciled December 14, 2026 (Asia/Tehran).

The existing `/api/*` route space is API version 1. The API context middleware sets `X-API-Version: 1` and `X-Correlation-ID` on responses it handles. The standard JSON envelope includes the corresponding fields in `meta`. Browser session endpoints such as `/login` and `/register` are web routes, and existing validation, auth refusals, empty responses and streamed media retain their endpoint-specific behavior. [API middleware](../../app/Http/Middleware/AttachApiContractContext.php) · [Bootstrap and exception handling](../../bootstrap/app.php)

Additive fields are allowed in v1. Removing a field, changing its meaning/type, or changing a path requires a new `/api/v2/*` contract and an explicit client migration. Numeric database IDs currently used by existing clients are compatibility fields only. New integrations use `public_id` ULIDs, and v1 resources add those ULIDs before numeric IDs can be deprecated.

Standard success envelopes contain `success`, `message`, `data` and `meta`. Standard error envelopes contain `success`, `message`, stable `code`, `errors` and `meta`. The API validation envelope uses `validation_failed` and dotted field names. Keep the date, decimal and money representation of each existing client contract. Resources that use money objects serialize integer minor units with currency, while compatibility fields and date-only fields retain their existing formats. [Envelope implementation](../../app/Http/Controllers/Api/ApiController.php) · [Panel wire adapter](../../frontend/src/modules/checkupino/api/wire.ts)

Pagination inputs are capped and sorting/filtering must be allowlisted. Resources and DTO/Form Request boundaries own external serialization; raw Eloquent models are not an acceptable new API contract. PII, medical answers, secret references, disk paths, and provider payloads are excluded unless an explicitly authorized private resource requires a reviewed subset.

The August Phase 1 baseline covered 68 API routes. Current routes and request rules are in [routes/api.php](../../routes/api.php), with separate [web auth routes](../../routes/auth.php). Newer panel and assessment flows use current source and the evidence in [the active tracker](../../CURRENT_TASK.md). [August baseline](../audits/phase-1-verification-gate-2026-08-16.md) · [NestJS porting guide](nestjs-panel-port.md)
