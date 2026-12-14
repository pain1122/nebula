<?php
/** Standalone CLI collector; explicitly included only by the bounded browser bundle. */
if (PHP_SAPI !== 'cli' && ! defined('WP_IMAGE_COLLECTOR_LIBRARY')) {
    http_response_code(404);
    exit;
}

function wpCollectInside(string $path, string $root): bool
{
    $path = str_replace('\\', '/', $path);
    $root = rtrim(str_replace('\\', '/', $root), '/');
    if (DIRECTORY_SEPARATOR === '\\') {
        $path = strtolower($path);
        $root = strtolower($root);
    }
    return $path === $root || strpos($path, $root.'/') === 0;
}

function wpCollectPath(string $path): bool
{
    if ($path === '' || strlen($path) > 2048 || preg_match('//u', $path) !== 1
        || preg_match('/[\x00-\x1f\x7f\\\\:<>"|?*]/', $path) || $path[0] === '/') {
        return false;
    }
    foreach (explode('/', $path) as $part) {
        $decoded = rawurldecode($part);
        if ($part === '' || $part === '.' || $part === '..' || $decoded === '.' || $decoded === '..'
            || preg_match('/[\/\\\\\x00-\x1f\x7f]/', $decoded)) {
            return false;
        }
    }
    return preg_match('/\.(?:jpe?g|jfif|png|webp|gif|avif|bmp|tiff?)$/i', $path) === 1;
}

function wpCollectProbe(string $uploads, string $relative): ?array
{
    if (! wpCollectPath($relative)) {
        throw new RuntimeException('Unsafe image path.');
    }
    $path = $uploads.DIRECTORY_SEPARATOR.str_replace('/', DIRECTORY_SEPARATOR, $relative);
    clearstatcache(true, $path);
    if (! is_file($path)) {
        return null;
    }
    $real = realpath($path);
    if ($real === false || ! wpCollectInside($real, $uploads) || ! is_readable($real)) {
        throw new RuntimeException('Image resolves outside its uploads root or is unreadable.');
    }
    $actual = str_replace(DIRECTORY_SEPARATOR, '/', substr($real, strlen($uploads) + 1));
    if (! wpCollectPath($actual)) {
        throw new RuntimeException('Resolved filename is not portable/safe.');
    }
    return ['absolute' => $real, 'relative' => $actual, 'uploads_root' => $uploads];
}

function wpCollectDirectory(string $directory, array &$cache): array
{
    if (isset($cache[$directory])) {
        return $cache[$directory];
    }
    $names = [];
    $complete = true;
    $visited = 0;
    if (is_dir($directory)) {
        $iterator = new DirectoryIterator($directory);
        foreach ($iterator as $entry) {
            if ($entry->isDot()) {
                continue;
            }
            if (++$visited > 10000) {
                $complete = false;
                break;
            }
            $name = $entry->getFilename();
            if (preg_match('//u', $name) === 1) {
                $names[] = $name;
            }
        }
    }
    sort($names, SORT_STRING);
    return $cache[$directory] = ['names' => $names, 'complete' => $complete];
}

function wpCollectResolve(string $uploads, string $requested, bool $originals, array &$cache): array
{
    $exact = wpCollectProbe($uploads, $requested);
    if ($exact !== null) {
        return $exact + ['resolution' => $exact['relative'] === $requested ? 'exact' : 'case_only'];
    }
    $folder = dirname($requested);
    $prefix = $folder === '.' ? '' : $folder.'/';
    $directory = realpath($uploads.DIRECTORY_SEPARATOR.str_replace('/', DIRECTORY_SEPARATOR, $folder));
    if ($directory === false) {
        return ['resolution' => 'missing_directory', 'candidates' => []];
    }
    if (! wpCollectInside($directory, $uploads)) {
        throw new RuntimeException('Image directory escapes the uploads root.');
    }
    $index = wpCollectDirectory($directory, $cache);
    $name = basename($requested);
    $case = [];
    foreach ($index['names'] as $candidate) {
        if (strcasecmp($candidate, $name) === 0) {
            $probe = wpCollectProbe($uploads, $prefix.$candidate);
            if ($probe !== null) {
                $case[$probe['relative']] = $probe;
            }
        }
    }
    if (count($case) === 1 && $index['complete']) {
        return reset($case) + ['resolution' => 'case_only'];
    }
    $original = [];
    if (preg_match('/\A(.+)-[0-9]{1,5}x[0-9]{1,5}(\.[^.]+)\z/u', $name, $parts)) {
        foreach ([$parts[1].$parts[2], $parts[1].'-scaled'.$parts[2]] as $candidate) {
            $probe = wpCollectProbe($uploads, $prefix.$candidate);
            if ($probe !== null) {
                $original[$probe['relative']] = $probe;
            }
        }
    }
    if ($originals && count($original) === 1 && count($case) === 0) {
        return reset($original) + ['resolution' => 'unique_original_for_missing_resize'];
    }
    $suggestions = array_keys($case + $original);
    $stem = preg_replace('/-[0-9]+x[0-9]+(?=\.[^.]+$)/', '', $name);
    $stem = pathinfo($stem, PATHINFO_FILENAME);
    // Nearby names are report-only. Never select a typo/fuzzy match automatically.
    if (strlen($stem) >= 8) {
        $start = strtolower(substr($stem, 0, min(12, strlen($stem))));
        foreach ($index['names'] as $candidate) {
            if (count($suggestions) >= 8) {
                break;
            }
            if (strpos(strtolower($candidate), $start) === 0 && wpCollectPath($prefix.$candidate)) {
                $probe = wpCollectProbe($uploads, $prefix.$candidate);
                if ($probe !== null && ! in_array($probe['relative'], $suggestions, true)) {
                    $suggestions[] = $probe['relative'];
                }
            }
        }
    }
    return ['resolution' => count($case) > 1 || count($original) > 1 ? 'ambiguous' : 'missing',
        'candidates' => $suggestions, 'directory_listing_complete' => $index['complete']];
}

function wpCollectOutput(string $path, array $forbidden): string
{
    if ($path === '' || preg_match('/[\x00-\x1f\x7f]/', $path)
        || preg_match('~(^|[\\\\/])\.\.([\\\\/]|$)~', $path)
        || ! ($path[0] === '/' || preg_match('~\A[A-Za-z]:[\\\\/]~', $path))) {
        throw new RuntimeException('--out must be an absolute private directory path without ..');
    }
    $missing = [];
    $parent = $path;
    while (! file_exists($parent)) {
        $missing[] = basename($parent);
        $next = dirname($parent);
        if ($next === $parent) {
            throw new RuntimeException('Cannot resolve output parent.');
        }
        $parent = $next;
    }
    $real = realpath($parent);
    if ($real === false || ! is_dir($real)) {
        throw new RuntimeException('Output parent is not a directory.');
    }
    $output = $real;
    foreach (array_reverse($missing) as $segment) {
        $output .= DIRECTORY_SEPARATOR.$segment;
    }
    foreach ($forbidden as $root) {
        if (wpCollectInside($output, $root)) {
            throw new RuntimeException('Export output must be outside both WordPress/upload roots.');
        }
    }
    if (preg_match('~(?:^|[\\\\/])(?:public_html|htdocs|httpdocs)(?:[\\\\/]|$)~i', $output)) {
        throw new RuntimeException('Use a private home folder, outside the public web directories.');
    }
    if (! is_dir($output) && ! mkdir($output, 0700, true)) {
        throw new RuntimeException('Cannot create private output directory.');
    }
    $canonical = realpath($output);
    foreach ($forbidden as $root) {
        if ($canonical === false || wpCollectInside($canonical, $root)) {
            throw new RuntimeException('Resolved output is not outside the source roots.');
        }
    }
    return $canonical;
}

function wpCollectCopy(array $file, string $destination, int $maxBytes, int $remaining, float $deadline): array
{
    $input = fopen($file['absolute'], 'rb');
    if ($input === false) {
        throw new RuntimeException('Cannot open source image.');
    }
    $output = null;
    $temporary = $destination.'.partial';
    $created = false;
    $committed = false;
    try {
        $before = fstat($input);
        clearstatcache(true, $file['absolute']);
        $current = realpath($file['absolute']);
        if ($current === false || $current !== $file['absolute'] || ! wpCollectInside($current, $file['uploads_root'])) {
            throw new RuntimeException('Source path changed or escaped before collection.');
        }
        $now = stat($file['absolute']);
        if (($before['mode'] & 0170000) !== 0100000 || $before['ino'] !== $now['ino'] || $before['dev'] !== $now['dev']) {
            throw new RuntimeException('Source changed before collection.');
        }
        if ($before['size'] < 1 || $before['size'] > $maxBytes || $before['size'] > $remaining) {
            throw new RuntimeException('Empty image or file/total byte limit exceeded.');
        }
        $head = fread($input, 65536);
        $mime = class_exists('finfo') ? (new finfo(FILEINFO_MIME_TYPE))->buffer($head) : false;
        if ($mime === false && function_exists('getimagesizefromstring')) {
            $size = @getimagesizefromstring($head);
            $mime = is_array($size) ? ($size['mime'] ?? false) : false;
        }
        if (! in_array($mime, ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/bmp', 'image/x-ms-bmp', 'image/tiff'], true)) {
            throw new RuntimeException('Not a recognized raster-image header; not collected.');
        }
        rewind($input);
        $directory = dirname($destination);
        if (! is_dir($directory) && ! mkdir($directory, 0700, true)) {
            throw new RuntimeException('Cannot create bundle directory.');
        }
        if (file_exists($destination)) {
            throw new RuntimeException('Refusing to overwrite an existing output file.');
        }
        $output = fopen($temporary, 'x+b');
        if ($output === false) {
            throw new RuntimeException('Refusing to overwrite an existing output file.');
        }
        $created = true;
        $hash = hash_init('sha256');
        $bytes = 0;
        while (! feof($input)) {
            if (microtime(true) > $deadline) {
                throw new RuntimeException('Collection time budget reached.');
            }
            $chunk = fread($input, 65536);
            if ($chunk === false) {
                throw new RuntimeException('Image read failed.');
            }
            $bytes += strlen($chunk);
            if ($bytes > $maxBytes || $bytes > $remaining) {
                throw new RuntimeException('Image grew beyond the collection limit.');
            }
            hash_update($hash, $chunk);
            $offset = 0;
            while ($offset < strlen($chunk)) {
                $written = fwrite($output, substr($chunk, $offset));
                if ($written === false || $written === 0) {
                    throw new RuntimeException('Bundle write failed.');
                }
                $offset += $written;
            }
        }
        $after = fstat($input);
        if ($bytes !== $before['size'] || $before['size'] !== $after['size'] || $before['mtime'] !== $after['mtime']) {
            throw new RuntimeException('Source changed while being copied.');
        }
        $digest = hash_final($hash);
        fclose($output);
        $output = null;
        if (! hash_equals($digest, hash_file('sha256', $temporary)) || file_exists($destination) || ! rename($temporary, $destination)) {
            throw new RuntimeException('Staged integrity/exclusive commit failed.');
        }
        $committed = true;
        return ['bytes' => $bytes, 'sha256' => $digest, 'mime_header' => $mime,
            'source_mtime' => $before['mtime'], 'admission' => 'not_scanned_or_imported'];
    } finally {
        fclose($input);
        if (is_resource($output)) {
            fclose($output);
        }
        // Only remove the new partial output this call created, never a source.
        if ($created && ! $committed && is_file($temporary)) {
            unlink($temporary);
        }
    }
}

function wpCollectMain(array $options): int
{
    umask(0077);
    if (! isset($options['manifest'], $options['out'])) {
        throw new RuntimeException('Usage: php collect-source-images.php --manifest=images.json --profile-root=/SITE --main-root=/SITE --out=/PRIVATE --allow-originals (either root may be omitted)');
    }
    $manifestPath = realpath($options['manifest']);
    if ($manifestPath === false || ! is_file($manifestPath)) {
        throw new RuntimeException('Manifest must be a local regular file, not a URL.');
    }
    if (filesize($manifestPath) > 2 * 1024 * 1024) {
        throw new RuntimeException('Manifest exceeds2MiB.');
    }
    $raw = file_get_contents($manifestPath);
    $manifest = json_decode($raw, true, 32, JSON_THROW_ON_ERROR);
    if (($manifest['schema_version'] ?? null) !== 1 || ($manifest['purpose'] ?? null) !== 'wordpress-source-image-collection' || ! is_array($manifest['sites'] ?? null)) {
        throw new RuntimeException('Invalid collection manifest.');
    }
    $roots = [];
    $forbidden = [];
    $requested = [];
    foreach (['profile', 'main'] as $site) {
        if (! isset($options[$site.'-root'])) {
            continue;
        }
        $root = realpath($options[$site.'-root']);
        $uploads = $root === false ? false : realpath($root.'/wp-content/uploads');
        if ($root === false || $uploads === false || ! is_dir($uploads) || ! is_file($root.'/wp-load.php')) {
            throw new RuntimeException('Invalid '.$site.' WordPress root; expected wp-load.php and wp-content/uploads.');
        }
        $files = $manifest['sites'][$site]['files'] ?? null;
        if (! is_array($files) || ! $files || count($files) > 5000) {
            throw new RuntimeException('Invalid bounded '.$site.' file list.');
        }
        $seen = [];
        foreach ($files as $entry) {
            if (! is_array($entry) || ! is_string($entry['path'] ?? null) || ! wpCollectPath($entry['path']) || isset($seen[$entry['path']])) {
                throw new RuntimeException('Invalid/duplicate '.$site.' image path in manifest.');
            }
            $seen[$entry['path']] = true;
            $requested[] = ['site' => $site, 'path' => $entry['path']];
        }
        $roots[$site] = $uploads;
        $forbidden[] = $root;
        $forbidden[] = $uploads;
    }
    if (! $roots) {
        throw new RuntimeException('Supply --profile-root and/or --main-root.');
    }
    if (count($roots) === 2 && $roots['profile'] === $roots['main']) {
        throw new RuntimeException('The confirmed source sites have separate uploads; identical roots are refused.');
    }
    foreach (['max-file-mb' => 32, 'max-total-mb' => 512] as $option => $default) {
        $value = (string) ($options[$option] ?? $default);
        if (! ctype_digit($value) || (int) $value < 1 || (int) $value > 4096) {
            throw new RuntimeException('Invalid '.$option.' bound.');
        }
        $limits[$option] = (int) $value * 1024 * 1024;
    }
    $base = wpCollectOutput($options['out'], $forbidden);
    $job = $base.'/wordpress-images-'.gmdate('Ymd-His').'-'.bin2hex(random_bytes(4));
    if (! mkdir($job, 0700)) {
        throw new RuntimeException('Cannot create exclusive collection folder.');
    }
    $report = ['schema_version' => 1, 'scope' => 'collection_only_no_scan_no_import', 'created_at_utc' => gmdate('c'),
        'collector_sha256' => hash_file('sha256', __FILE__), 'php_version' => PHP_VERSION,
        'manifest_sha256' => hash('sha256', $raw), 'allow_originals' => isset($options['allow-originals']),
        'roots' => $roots, 'limits' => $limits, 'files' => []];
    $cache = [];
    $staged = [];
    $caseKeys = [];
    $total = 0;
    $start = microtime(true);
    foreach ($requested as $entry) {
        $result = ['site' => $entry['site'], 'requested_path' => $entry['path']];
        try {
            if (microtime(true) - $start > 180) {
                throw new RuntimeException('Collection time budget reached; use a smaller manifest.');
            }
            $file = wpCollectResolve($roots[$entry['site']], $entry['path'], isset($options['allow-originals']), $cache);
            $result['resolution'] = $file['resolution'];
            if (! isset($file['absolute'])) {
                $result['status'] = 'unresolved';
                $result['candidates'] = $file['candidates'];
                $result['directory_listing_complete'] = $file['directory_listing_complete'] ?? true;
            } else {
                $archivePath = $entry['site'].'/wp-content/uploads/'.$file['relative'];
                $caseKey = strtolower($archivePath);
                if (isset($caseKeys[$caseKey]) && $caseKeys[$caseKey] !== $archivePath) {
                    throw new RuntimeException('Case-only destination collision.');
                }
                $caseKeys[$caseKey] = $archivePath;
                if (! isset($staged[$archivePath])) {
                    $destination = $job.'/files/'.$archivePath;
                    $facts = wpCollectCopy($file, $destination, $limits['max-file-mb'], $limits['max-total-mb'] - $total, $start + 180);
                    $total += $facts['bytes'];
                    $staged[$archivePath] = $facts + ['destination' => $destination];
                }
                $result += array_diff_key($staged[$archivePath], ['destination' => true]);
                $result['resolved_path'] = $file['relative'];
                $result['archive_path'] = 'files/'.$archivePath;
                $result['status'] = 'collected';
            }
        } catch (Throwable $error) {
            $result['status'] = 'failed';
            $result['error'] = $error->getMessage();
        }
        $report['files'][] = $result;
    }
    $report['counts'] = ['requested' => count($requested), 'collected_references' => count(array_filter($report['files'], static function ($r) { return $r['status'] === 'collected'; })),
        'unique_files' => count($staged), 'bytes' => $total];
    $reportPath = $job.'/collection-report.json';
    $zipPath = $job.'/wordpress-source-images.zip';
    $report['bundle_format'] = class_exists('ZipArchive') ? 'zip' : 'directory';
    $report['complete'] = $report['counts']['requested'] === $report['counts']['collected_references'];
    $reportJson = json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    if (file_put_contents($reportPath, $reportJson, LOCK_EX) !== strlen($reportJson)) {
        throw new RuntimeException('Cannot write collection report.');
    }
    if (class_exists('ZipArchive')) {
        $partialZip = $zipPath.'.partial';
        $zip = new ZipArchive;
        if ($zip->open($partialZip, ZipArchive::CREATE | ZipArchive::EXCL) !== true) {
            throw new RuntimeException('Cannot create exclusive ZIP; collected files/report remain in '.$job);
        }
        foreach ($staged as $name => $facts) {
            if (! $zip->addFile($facts['destination'], 'files/'.$name)) {
                throw new RuntimeException('ZIP add failed; collected files/report remain in '.$job);
            }
            $zip->setCompressionName('files/'.$name, ZipArchive::CM_STORE);
        }
        if (! $zip->addFile($reportPath, 'collection-report.json')) {
            throw new RuntimeException('Cannot add ZIP report.');
        }
        if (! $zip->close() || file_exists($zipPath) || ! rename($partialZip, $zipPath)) {
            throw new RuntimeException('ZIP close failed; collected files/report remain in '.$job);
        }
    }
    echo ($report['complete'] ? 'COMPLETE' : 'PARTIAL').': '.$report['counts']['collected_references'].'/'.count($requested).' references; '.count($staged).' unique image files.', PHP_EOL;
    echo 'Report: '.$reportPath, PHP_EOL;
    echo class_exists('ZipArchive') ? 'Download: '.$zipPath.PHP_EOL : 'Bundle folder: '.$job.' (ZIP extension unavailable; compress this folder in File Manager).'.PHP_EOL;
    return $report['complete'] ? 0 : 2;
}

if (! defined('WP_IMAGE_COLLECTOR_LIBRARY') && isset($_SERVER['SCRIPT_FILENAME']) && realpath($_SERVER['SCRIPT_FILENAME']) === __FILE__) {
    try {
        $options = getopt('', ['manifest:', 'profile-root:', 'main-root:', 'out:', 'allow-originals', 'max-file-mb:', 'max-total-mb:']);
        exit(wpCollectMain($options));
    } catch (Throwable $error) {
        fwrite(STDERR, 'Collector stopped: '.$error->getMessage().PHP_EOL);
        exit(1);
    }
}
