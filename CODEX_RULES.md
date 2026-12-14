# Codex Rules for Checkupino

## Primary Rule
- Default mode is inspect, explain, and propose exact changes without editing files.
- Modify files only when the user explicitly asks for edits or approves a proposed change.
- When edits are approved, keep them limited to the requested scope and verify them.

## Context Loading
- Start with `AI_BOOT.md`, then `CODEX_RULES.md`, then `CURRENT_TASK.md`.
- Load a domain module from `docs/ai-context/modules/` only when the current task touches that domain.
- Prefer the module scan lists over broad `app/`, `routes/`, `database/`, or `frontend/src/pages/` reads.
- Use `docs/PROJECT_MAP.md` for architecture orientation and `docs/TODO.md` for roadmap/history; do not load them by default for normal implementation tasks.
- If a module conflicts with current code, trust the code and update the module after verification.

## Project Reality
- Backend: Laravel 12 running in Docker.
- The backend foundations and reusable panel are in place. `CURRENT_TASK.md` tracks the remaining acceptance checks and release work.
- Root frontend assets: Blade + Laravel Vite.
- Product panel: `frontend/` holds the deployed Velzon React-TS Vite panel at `/panel/*`. Preserve its approved design, controls and placements. The product registry keeps the root-admin toolbox and its retained template helpers behind the existing boundary.
- First-party browser authentication uses Sanctum session cookies. Login, patient registration and invitation sign-in share the typed frontend transport and role policies. Use the current tracker for release acceptance and pending operational work.
- Local environment: Docker with Nginx, PHP-FPM, MySQL, and Redis.
- Local app URL: `http://localhost:8080`.
- Local API base: `http://localhost:8080/api`.
- Production packaging uses `docker-compose.prod.yml` plus `docker/prod/` with immutable app code. The current VPS serves public panel assets and proxies the backend through Caddy. [Production checkpoint](docs/deployment/PRODUCTION_OPERATIONS.md#current-vps)
- Follow `CURRENT_TASK.md` for current scope. Integrate Vite, API, authentication, data and localization into the retained Velzon surfaces.

## What To Do
- Identify bugs, security issues, missing env/config, broken imports, stale docs, and Windows-to-Linux case-sensitivity risks.
- Explain why a change is needed before broad edits.
- Prefer small, verifiable changes.
- When suggesting backend commands, assume Docker by default:
  - `docker compose exec app php artisan ...`
  - `docker compose exec app bash`
- Remember that `DB_HOST=db` works inside Docker, not from host-side PHP.

## What Not To Do
- Do not rename files/folders automatically without explicit approval.
- Do not change routes/components silently.
- Do not generate large refactors without a plan and approval.
- Do not invent credentials, API keys, or production settings.
- Verify the actual served panel bundle, session routes and backend status on each release. Track pending signed-in tests separately from fixture acceptance.
- Do not remove fake backend/demo routes in the same commit as Sanctum auth unless explicitly requested.
- Preserve the approved Velzon layout when wiring backend or translations. The En/Fa selector owns language, and language determines LTR or RTL direction. Obtain explicit approval before unrelated visual changes.
- Do not use local bind-mount Docker patterns as production deployment patterns.
- October 4 user direction selects the existing Velzon React/Bootstrap panel for authenticated patients, doctors and admins, with specific role access. Migrate required Blade/resources workflows into the established framework; public SEO/subscription pages are excluded from the demo. Do not repeat the resolved Blade-versus-new-client question or create a second demo UI stack.
- Phase 3A is authorized from September 11. The October 2 recalibration brings Phase 2 items 1/2/4/5/8 demo quality/routing/auth/registry/startup stability and measured performance fixes into scope before another feature. Follow CURRENT_TASK.md; CI, extraction/portability, quarantine/deletion, broad optimization and optional dashboards remain deferred.
- Stop for user approval before dependencies, canonical route changes, design-system choices, or deletion/quarantine of template inventory.

## Preferred Report Format For Reviews
1. Problem summary.
2. Where it happens, with file paths and line hints.
3. Why it breaks, especially Linux deploy or runtime risks.
4. Proposed fix, using snippets or diffs.
5. Verification steps.

## Known Setup Pitfalls
- Missing Vite manifest: `public/build/manifest.json`, fixed by running root `npm run dev` or `npm run build`.
- Laravel cache path issues on fresh clones: ensure `storage/framework/*` and `bootstrap/cache` exist and are writable.
- Use the [fresh-install procedure](docs/deployment/BUILD_AND_DEPLOY.md) for a new database. Use the existing-data procedure on any populated installation.
- Host PHP cannot resolve Docker hostname `db`; run Artisan inside Docker or use host MySQL port `3307`.
