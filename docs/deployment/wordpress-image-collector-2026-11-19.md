# PHP source-image collector and filename recheck

November19,2026, Asia/Tehran. User supplied the extracted theme in `profile_sapiba/` and confirmed the custom recommendation behavior is theme-owned. The later correction says hosting access is DirectAdmin File Manager/browser only: use the prepared [browser collection package](wordpress-directadmin-image-collector-2026-11-19.md). The SSH instructions below are an optional CLI alternative, not the current next action. No source-host command or actual image collection has been run by the assistant.

## Files and command

Upload [collect-source-images.php](../../scripts/content/wordpress/collect-source-images.php) and the prepared private `.local/wordpress-import/source-image-collection.json` to a private folder on the hosting account. The JSON contains only the104 requested relative image paths/source references:13 from profile.sapiba.ir and91 from sapiba.ir. Keep it out of Git with the other source exports. No Composer, WordPress bootstrap, database credentials or plugin is required.

In the hosting SSH terminal, from the folder containing both uploaded files, replace both WordPress-root placeholders and run:

```bash
php collect-source-images.php \
  --manifest=source-image-collection.json \
  --profile-root="/FULL/PATH/TO/PROFILE_WORDPRESS" \
  --main-root="/FULL/PATH/TO/MAIN_WORDPRESS" \
  --out="$HOME/checkupino-exports" \
  --allow-originals
```

Each root is the site's WordPress directory containing `wp-load.php` and `wp-content/uploads`, not the uploads directory itself. The two roots remain separate. If they are on separate accounts/servers, run once per account with only its corresponding root option. Output must be outside both website/upload roots and public web directories.

The command creates an exclusive timestamp/random job folder, copies selected files while preserving their actual paths under separate profile/main folders, and writes `collection-report.json`. With the existing PHP ZIP extension, it produces `wordpress-source-images.zip` containing complete selected files plus the report. Without ZIP, it leaves the same folder bundle for File Manager compression; no extension installation is required. Download that ZIP/bundle and return it under `.local/wordpress-import/`.

`COMPLETE`/exit0 means all requested references were collected, not that files are safe or imported. `PARTIAL`/exit2 still supplies the collected subset and report; return both so unresolved names can be reviewed. A setup/output error exits1. Each new run uses a new output folder and never overwrites source files or an earlier collection.

## Filename correction policy

The prior inline list came from HTML URLs, not an on-server filesystem inventory. Rechecking the11 curated bodies found100 image elements,91 unique upload paths and82 resized filenames. These elements have no lazy-load/srcset attributes, so there are no hidden authoritative alternatives in those attributes. One Elementor placeholder is separate and not requested as article content.

The HTML references the mixed-character path `2022/12/Diabetes-diagnosis-blood-sugar-level-1024\u062800-300x205.jpg`, with `\u0628` representing the single source character. The 13 first-site paths match the supplied attachment metadata. The archive intake records which paths had matching filesystem bytes. [Image bundles readback](wordpress-image-bundles-received-2026-11-19.md)

Collector resolution is deliberately narrow:

- Exact existing files are preferred and actual canonical path/case is recorded.
- A unique case-only counterpart can be collected, with correction recorded.
- With `--allow-originals`, a missing `name-WxH.ext` can use one verified `name.ext` or `name-scaled.ext` counterpart. If both exist, it stays ambiguous. No resizing/re-encoding or source rename occurs; the actual original is preserved and the requested URL remains in the report.
- Typo/prefix candidates are reported from the same requested folder only, never automatically selected. The script does not recursively search all uploads or substitute a similar-looking image. Directory-name inspection is bounded to10,000 entries per folder and reports incomplete searches.

The uploaded report will establish which names really exist and which corrected paths were collected. A filename/header match is not visual proof that an image belongs to an article; image/content review and actual application admission remain separate. Missing files and uncertain replacements stay explicit.

## Bounds and safeguards

The tool is CLI-only. It never loads WordPress/theme code, queries SQL, performs HTTP requests or executes shell commands. It reads only manifest-selected files inside the two declared upload roots; symlink escapes, traversal, executable/nonimage paths and non-raster headers are refused. Private exports are refused inside website/public directories.

Default bounds are32MiB per file,512MiB total,180seconds and5,000 requested paths per site. The file/total collection bounds can be set with `--max-file-mb` and `--max-total-mb`; these do not modify the Checkupino upload policy. A new staging file is committed only after the copied SHA256 is checked; incomplete outputs are excluded and removed only from their newly created staging location. Original source bytes are unchanged. Shared originals are deduplicated by actual source path within the bundle while preserving every request-to-file mapping.

The report records actual MIME header, size, SHA256, source mtime, selected path, resolution, manifest/tool hashes and PHP version. Files are explicitly `not_scanned_or_imported`; header checks are not ClamAV/content-validation evidence. No clean/published verdict or existing app file/role/storage permission is granted.

The inspected upstream theme and raw imports are excluded from both Git and backend Docker build context. No Docker build or app recreation occurred. These exclusions preserve private/third-party source files without deleting or changing them.

## Verification

The [standalone synthetic test](../../scripts/content/wordpress/test-source-image-collector.php) passes on the existing pinned PHP8.3 image, UID33, read-only scripts, network none and temporary synthetic files only. It covers exact/case/unique-original behavior, ambiguous originals, typo suggestions, UTF8 ZIP names, deduplication, separate-root identity, byte/hash preservation, source nonmutation, nonimage/symlink/path/webroot/size/remote-manifest refusal and exclusive runs. It also passes with PHP `-n`, exercising the ZIP-free directory fallback. No live WordPress files, configuration, database, scanner or queued jobs were accessed by those tests.

[Static theme findings](wordpress-theme-mapping-2026-11-19.md) resolve where recommendations are implemented. Current import still needs actual image bytes, the bounded text-policy work and a concrete persistence/apply package; clinical activation and CURRENT_TASK5/6 remain deferred.
