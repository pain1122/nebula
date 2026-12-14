# Temporary phone-accessible HTTPS demo

Supersedes the Radmin client plan: phone visitors only need a browser. Existing backend services must be healthy. No application-code, migration, key, worker or scanner change. The Node helper uses installed Vite to build a separate disposable panel, then listens only on127.0.0.1:8090. The normal static admin is untouched. This is a supervised development preview, not an always-on production deployment.

## Operator steps

1. Remove the now-unused firewall rule in Administrator PowerShell:

```powershell
Remove-NetFirewallRule -Name Checkupino-Radmin-Demo -ErrorAction SilentlyContinue
```

2. Start the existing backend from the project directory; do not build or recreate it:

```powershell
docker compose --project-name checkupino --file docker-compose.yml start db redis app nginx
if ($LASTEXITCODE -ne 0) { throw 'Backend startup failed.' }
curl.exe --fail --max-time 15 http://localhost:8080/up
```

3. Install the official tunnel tool, if absent, then open a new PowerShell so PATH is refreshed:

```powershell
winget install --id Cloudflare.cloudflared --exact
```

4. In terminal1, keep this running:

```powershell
cloudflared tunnel --protocol http2 --url http://127.0.0.1:8090
```

Copy the printed `https://...trycloudflare.com` URL. A502 before step5 is expected because the temporary preview has not started. Do not share the link yet.

5. In terminal2, from the project root, substitute that exact URL:

```powershell
node scripts/demo/phone-preview.mjs https://YOUR-URL.trycloudflare.com
```

The helper builds using installed dependencies; it installs nothing. It temporarily appends only the exact hostname to `SANCTUM_STATEFUL_DOMAINS` and sets `APP_DEBUG=false`. It records prior values under ignored `.local/phone-demo/restore.json`, preserves all other configuration and refuses existing config cache, duplicate keys, interpolated domain lists, pending restore state or concurrent environment edits. API and CSRF proxy requests retain their actual Origin/Host; no origin rewriting or CSRF bypass. Proxy responses mark cookies Secure and private/no-store. Config, dependencies and URL checks are not live browser acceptance.

6. After READY, open the printed `/panel/` link. Verify login, navigation, one authorized image and logout on a phone using Iranian mobile data without VPN before giving it to the client. Existing account permissions apply; this is not a read-only mirror. Use only intended synthetic demo accounts/files. Do not share root credentials. The public URL is reachable by anyone who has it; application login remains required.

## Stop and restore

Stop cloudflared first, then press Ctrl+C in the preview terminal. The preview restores only its two environment keys, provided no concurrent edits occurred. If the preview was force-killed or reports pending recovery, stop it and run:

```powershell
node scripts/demo/restore-phone-preview.mjs
```

Do not run manual restore while the preview is still running. It refuses changed settings instead of overwriting them. A new quick tunnel gets a new hostname: stop/restore the old preview before rebuilding for the new URL. Keep both terminals, laptop and backend running for the demo. No router forwarding or inbound web firewall rule is needed. Local receipts and generated builds remain ignored. No deployment/commit/push is implied.

Current status: helper syntax and installed Vite configuration resolution pass. Tunnel creation, frontend build, effective temporary config and real phone login/media/logout remain pending operator execution. The latest inspection found app/nginx/db/Redis stopped despite earlier startup output; recheck rather than assuming recovery succeeded.

References: [Cloudflare quick tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/), [official downloads](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/).

## November8 tunnel attempt

Without VPN, api.trycloudflare.com failed DNS resolution. With VPN, hostname allocation/API access succeeded but no edge connection registered: repeated TLS EOF and built-in prechecks failed UDP/QUIC and TCP/HTTP2 on7844. The allocated URL is not a working tunnel. Exact filtering/interception/routing cause is unproven. Use VPN full/global TUN routing for cloudflared and its edge connections, then retry the same HTTP2 command once; require Registered tunnel connection before preview/client acceptance. HTTP2 still needs outbound TCP7844, not443. Do not disable certificate validation or the firewall. No preview/config activation is established by these logs.

November8 09:40:30UTC: new VPN attempt passes DNS/UDP/TCP/API checks and registers an HTTP2 edge connection in Frankfurt. Tunnel transport is proven; optional feature-DNS warning did not prevent registration. Separate assistant preview preflight timed out on local8080/up; backend recovery/health, preview build and phone login remain pending. Keep the current tunnel running; do not reuse an earlier allocated hostname.

Follow-up: all four backend services are running. Bounded curl returns HTTP200 with no upstream errors; the repeated read-only preview --check passes URL/dependencies/uncached config/backend health. Earlier timeout is retained; no recovery mutation was needed. Next run the preview build for the currently registered tunnel and accept phone login/media/logout.

November8 follow-up: user saw public1033 after initial access. Local preview returns200 and both processes run, but tunnel /ready returns503/readyConnections0 and public panel530. A metrics connection gauge alone did not prove current readiness. Active quicktunnel hostname matches the preview. Restore full VPN/TUN connectivity while leaving the existing cloudflared process running so it can reconnect without hostname/build changes; require /ready200 and public success. No application/config change was needed for diagnosis; phone login/logout acceptance remains unverified.

November17 urgent login fix: backend recovered and new tunnel/preview READY, but login404 exposed a preview omission: the browser uses web POST /login and /logout, while the helper proxied only /api/ and /sanctum/. Added exact login/logout proxy regex; isolated temporary Vite8091 against the real backend returns Laravel419 for both empty tokenless requests (not404), proving routing and retained CSRF. Existing local API401 and CSRF204 also verified. Restart only the preview terminal for the same live tunnel URL, then accept real phone login/logout; no auth-policy/credential/schema change.

November17 requested Theme Customizer correction: removed first-visit automatic opening/seen-marker writes from RightSidebar. It starts closed and retains its existing button/toggle; layout/RTL and theme settings remain unchanged. Existing shell lifecycle6 tests and TypeScript pass. Restart the phone preview with the same current tunnel URL to rebuild this UI change; this does not update the separate normal static-admin image.

November17 questionnaire defaults: current-user identity now includes own phone with private/no-store; form prepopulates editable name/phone without extra private/health fetch or automatic submission. Focused questionnaire/auth27, TypeScript and PHP syntax pass; rebuild preview and refresh to obtain the current identity. Missing values remain empty; touched/cleared fields survive same-owner refresh, and contacts reset for a new owner. No migration, credential replacement or live questionnaire submission performed.

November18 patient-dashboard update: see patient-dashboard-reading-2026-11-18.md. New UI/source and the approved single bookmark table are delivered. Candidate was published without restarting the active preview/tunnel, with old assets retained and public/local HTML/JS verified. They later stopped and temporary settings were restored. Restart with a newly registered URL for remaining native category/archive/mobile/RTL acceptance; do not reuse a stopped hostname. General category reading/bookmarks are independent of still-disabled reviewed personal matching.

## November 21 local shipment

The operator chose the local stack for the presentation while the production host is undecided. Panel image `sha256:1b89f7643bca318bca4449edcecd5ea82e2ab16c6964b9d7b06062c20b754eb3` is healthy. The signed-in synthetic patient verified the 798-article library, an imported Farsi article and its category archive at 1440 and 390 pixels in English and Farsi. Farsi article fallback retained RTL in the English panel. The patient received 403 at the rule authoring API and 401 at the article API after logout. Article catalog revision 3243 and the two-job fingerprint match the saved release. The nine rules are disabled and patient matching is off.

The private browser verification is `.local/local-shipment-2026-11-21-fd038019/browser-verification.json` with SHA-256 `3af98891de221a8cdf04a064b4480b9e1ddcf51148b7e5c8f4ef50807c3e86c9`.

Cloudflared 2026.10.7 and the preview helper passed local checks. The preview port is free and the temporary settings are clear. For an invited presentation, the installed client supports `--allowed-mail` on the Quick Tunnel command in step 4. The preview helper in step 5 takes the new URL printed by that command. Verify the presentation login and logout on the active HTTPS link before sharing it. External tunnel connectivity is pending until presentation. [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)
