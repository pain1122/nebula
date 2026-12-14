# DirectAdmin browser image collection

November19,2026, Asia/Tehran. Both helper-generated ZIPs are now received and the user reports deleting the public helpers. [Completed intake and exact104-file reconciliation](wordpress-image-bundles-received-2026-11-19.md). Do not rerun collection for this accepted batch. The instructions below describe the completed procedure; current next work is the conversion/mapping dry-run.

The user corrected the previous terminal-access answer: only DirectAdmin File Manager/browser access is available. The [earlier SSH command](wordpress-image-collector-2026-11-19.md) is not the current next action. No further source queries or plugin archive are needed.

## Operator steps

Two self-contained PHP helpers and private `instructions.txt` are prepared under ignored `.local/wordpress-import/directadmin-ef4c9655a6788543/`. Only upload the matching PHP helper for each site; do not upload the instructions, manifest, CLI script or package receipt. Each helper already embeds its fixed per-site image list.

1. In DirectAdmin File Manager, locate each site's WordPress folder containing `wp-load.php` and `wp-content/uploads`. A normal domain uses `domains/<domain>/public_html`; a subdomain may use a separate or nested folder. Use the actual folder, not a guessed domain path.
2. Upload `checkupino-profile-ef4c9655a6788543.php` to the profile.sapiba.ir WordPress folder, and `checkupino-main-ef4c9655a6788543.php` to the sapiba.ir WordPress folder.
3. Open the corresponding HTTPS URL listed in the private instructions. Paste its temporary export code into the page and select **Collect images**, then **Download ZIP**. The code stays out of URLs. Run once per site and return both ZIPs, including any `PARTIAL` result.
4. If PHP ZIP support is absent, the page shows the private collection folder. Compress/download that folder in File Manager; no PHP-extension install is required.
5. Remove the two temporary public PHP helpers after download. Keep the generated private folders until receipt/integrity is verified. No source WordPress file is edited/deleted by these tools.

This package expires November22 at17:10:20 Tehran (13:40:20UTC). If delayed, regenerate locally with `node scripts/content/wordpress/build-browser-image-collectors.mjs`; a new exclusive package, code and72-hour expiry are produced. Do not print/commit the private export code. Local PHP helper links and the private instructions are supplied in the user response; no remote script has been uploaded or executed by the assistant.

## Implementation and limits

[build-browser-image-collectors.mjs](../../scripts/content/wordpress/build-browser-image-collectors.mjs) combines the existing [collector](../../scripts/content/wordpress/collect-source-images.php), [browser template](../../scripts/content/wordpress/source-image-browser.template.php) and the private source manifest. No dependency, SQL, WordPress/theme bootstrap, network fetch, application role/configuration or canonical Checkupino route is added. The original collector still refuses direct HTTP requests; only the explicitly bundled library is called by the authorized wrapper.

Each helper can read only its embedded list:13 profile-site paths or91 main-site paths. Request parameters cannot select roots, filenames, output paths or arbitrary actions. It autodetects the WordPress root beside itself and requires the normal `wp-content/uploads` structure. Exports are staged above the containing `public_html`/`htdocs`/`httpdocs`, in separate per-site random-package folders, never in public uploads. If `open_basedir` or filesystem permissions prevent private output, it stops; do not relocate the export to a public folder. Send the displayed error/folder path for adjustment.

The random256-bit export code authorizes POST actions and expires after72hours. Responses are private/no-store/no-referrer/no-index, with a restrictive content policy and no third-party resources. This code is independent of application/WordPress credentials. One file lock and persistent `started`/`done` state prevent duplicate collection: repeat clicks return the completed result; an interrupted/failed attempt refuses automatic replay. Return the private `run-state.json` for diagnosis if that occurs. The browser cannot automatically resume a killed PHP request, and shared-host execution/resource limits may still require a smaller package.

Collection bounds are32MiB per file,128MiB per site,180seconds, with the existing traversal/symlink/nonimage checks. Exact, unique case-only and unique missing-resize-to-original resolutions are logged; typo candidates remain unresolved. No source rename, recompression, clean verdict, publication or import occurs. Source-image hash/read-back checks remain; ZIP downloads also verify the committed size/SHA256 and cannot serve an arbitrary path. ZIP-free folder fallback stays private.

## Verification and next gate

[Synthetic HTTP tests](../../scripts/content/wordpress/test-source-image-browser.php), orchestrated by [the local runner](../../scripts/content/wordpress/test-browser-image-collectors.mjs), pass both with ZIP and with PHP `-n`/no ZIP. They exercise real browser-style GET/POST/ZIP responses over container-internal loopback, correct/wrong/malformed codes, expiry, private headers, fixed scope despite forged parameters, original/missing paths, private output, separate-site state under a shared public root, duplicate clicks, interrupted-attempt refusal and changed-ZIP denial. The standalone collector's CLI/ZIP and ZIP-free regression suites also pass.

All tests use the existing pinned PHP8.3 image `18eb9257`, UID33, network none, read-only scripts/fixtures, bounded CPU/memory/PIDs and synthetic tmpfs files. No image pull/build/Compose operation, real source file execution, database, scanner, worker or queued job is involved. PHP7.4+ and64-bit are required by the helper; only the pinned PHP8.3 runtime has been tested here.

Both real returned reports bind to the supplied helpers/manifests; filesystem filename reconciliation, copied-byte hashes and coarse visual inspection are complete in the intake report. Checkupino scan/content admission remains open. Theme interpretation/text-bound/converter/persistence work and CURRENT_TASK5/6 deferral are unchanged. Raw theme ZIP/directory and generated helpers remain excluded from Git and Docker build contexts.
