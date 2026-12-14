<?php
// Packaged with fixed paths and an expiring export-only code. Never loads WordPress.
// __COLLECTOR_LIBRARY__
// __BROWSER_CONFIG__

function wpBrowserEscape(string $value): string
{
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function wpBrowserPage(string $message, string $token = '', bool $download = false): void
{
    echo '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">';
    echo '<title>Checkupino image export</title><h1>'.wpBrowserEscape(WP_BROWSER_SITE).' image export</h1>';
    echo '<p>'.nl2br(wpBrowserEscape($message)).'</p>';
    echo '<form method="post"><input type="hidden" name="action" value="'.($download ? 'download' : 'collect').'">';
    if ($token === '') {
        echo '<label>Temporary export code <input name="token" type="password" required maxlength="64" autocomplete="off"></label> ';
    } else {
        echo '<input type="hidden" name="token" value="'.wpBrowserEscape($token).'">';
    }
    echo '<button type="submit">'.($download ? 'Download ZIP' : 'Collect images').'</button></form></html>';
}

function wpBrowserPrivateBase(string $root): string
{
    $ancestor = $root;
    while ($ancestor !== dirname($ancestor)) {
        if (preg_match('/\A(?:public_html|htdocs|httpdocs)\z/i', basename($ancestor))) {
            return wpCollectOutput(dirname($ancestor).'/checkupino-image-export-'.WP_BROWSER_SITE.'-'.WP_BROWSER_PACKAGE, [$ancestor]);
        }
        $ancestor = dirname($ancestor);
    }
    throw new RuntimeException('Cannot locate the private DirectAdmin folder above public_html. Send the WordPress folder path for adjustment.');
}

function wpBrowserState($handle, array $state): void
{
    $json = json_encode($state, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    if (! rewind($handle) || ! ftruncate($handle, 0) || fwrite($handle, $json) !== strlen($json) || ! fflush($handle)) {
        throw new RuntimeException('Cannot persist export state; do not repeat the collection.');
    }
}

function wpBrowserDownload(array $state, string $base): void
{
    $path = $state['zip'] ?? '';
    $real = is_string($path) ? realpath($path) : false;
    if ($real === false || $real !== $path || ! wpCollectInside($real, $base)
        || basename($real) !== 'wordpress-source-images.zip' || ! is_file($real)) {
        throw new RuntimeException('ZIP unavailable. Download/compress the collection folder through File Manager.');
    }
    $input = fopen($real, 'rb');
    if ($input === false) {
        throw new RuntimeException('Cannot open the collected ZIP.');
    }
    try {
        $stat = fstat($input);
        if ($stat['size'] !== ($state['zip_bytes'] ?? null) || $stat['size'] > 140 * 1024 * 1024) {
            throw new RuntimeException('ZIP size changed; download refused.');
        }
        $hash = hash_init('sha256');
        if (hash_update_stream($hash, $input) !== $stat['size'] || ! hash_equals($state['zip_sha256'] ?? '', hash_final($hash))) {
            throw new RuntimeException('ZIP integrity changed; download refused.');
        }
        rewind($input);
        header('Content-Type: application/zip');
        header('Content-Disposition: attachment; filename="wordpress-'.WP_BROWSER_SITE.'-images.zip"');
        header('Content-Length: '.$stat['size']);
        fpassthru($input);
    } finally {
        fclose($input);
    }
}

function wpBrowserMain(): void
{
    ini_set('display_errors', '0');
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: private, no-store, max-age=0');
    header('Pragma: no-cache');
    header('Referrer-Policy: no-referrer');
    header('X-Content-Type-Options: nosniff');
    header('X-Robots-Tag: noindex, nofollow, noarchive');
    header("Content-Security-Policy: default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
    if (time() > WP_BROWSER_EXPIRES) {
        http_response_code(410);
        echo 'This temporary exporter has expired. Remove the helper through File Manager.';
        return;
    }
    if (($_SERVER['REQUEST_METHOD'] ?? '') === 'GET') {
        wpBrowserPage('Copies only the selected article images. Paste the export code from instructions.txt.');
        return;
    }
    $token = $_POST['token'] ?? null;
    $action = $_POST['action'] ?? null;
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST' || (int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > 4096
        || ! is_string($token) || strlen($token) !== 64 || ! hash_equals(WP_BROWSER_TOKEN_HASH, hash('sha256', $token))
        || ! is_string($action) || ! in_array($action, ['collect', 'download'], true)) {
        http_response_code(404);
        echo 'Not found.';
        return;
    }
    $lock = null;
    try {
        umask(0077);
        if (PHP_VERSION_ID < 70400) {
            throw new RuntimeException('Select PHP7.4 or newer for this temporary helper in DirectAdmin.');
        }
        if (PHP_INT_SIZE < 8) {
            throw new RuntimeException('This bounded collector requires64-bit PHP.');
        }
        $root = realpath(__DIR__);
        if ($root === false || ! is_file($root.'/wp-load.php') || ! is_dir($root.'/wp-content/uploads')) {
            throw new RuntimeException('Place this helper beside wp-load.php in this site WordPress directory.');
        }
        $base = wpBrowserPrivateBase($root);
        $lock = fopen($base.'/run-state.json', 'c+b');
        if ($lock === false || ! flock($lock, LOCK_EX | LOCK_NB)) {
            throw new RuntimeException('An export is already running. Wait before opening this page again.');
        }
        $previous = stream_get_contents($lock);
        $state = $previous === '' ? null : json_decode($previous, true, 16, JSON_THROW_ON_ERROR);
        if ($state !== null && ($state['status'] ?? null) !== 'done') {
            throw new RuntimeException('An earlier attempt stopped. Do not repeat it; send the run-state.json file from '.$base.'.');
        }
        if ($state === null) {
            if ($action === 'download') {
                throw new RuntimeException('Collect the images before requesting a download.');
            }
            $state = ['status' => 'started', 'created_at_utc' => gmdate('c'), 'package' => WP_BROWSER_PACKAGE];
            wpBrowserState($lock, $state);
            $manifest = base64_decode(WP_BROWSER_MANIFEST, true);
            $manifestPath = $base.'/manifest.json';
            $manifestHandle = fopen($manifestPath, 'xb');
            if ($manifestHandle === false) {
                throw new RuntimeException('Refusing to overwrite an existing export manifest.');
            }
            try {
                if (fwrite($manifestHandle, $manifest) !== strlen($manifest)) {
                    throw new RuntimeException('Cannot write the fixed export manifest.');
                }
            } finally {
                fclose($manifestHandle);
            }
            if (function_exists('set_time_limit')) {
                @set_time_limit(180);
            }
            ob_start();
            try {
                $exit = wpCollectMain(['manifest' => $manifestPath, WP_BROWSER_SITE.'-root' => $root,
                    'out' => $base, 'allow-originals' => false, 'max-file-mb' => 32, 'max-total-mb' => 128]);
                $text = ob_get_contents();
            } finally {
                ob_end_clean();
            }
            if (! preg_match('/^Report: (.+)$/m', $text, $match)) {
                throw new RuntimeException('Export report unavailable; inspect the private export folder.');
            }
            $job = dirname(trim($match[1]));
            $zip = $job.'/wordpress-source-images.zip';
            $state = ['status' => 'done', 'exit' => $exit, 'message' => $text, 'job' => $job,
                'zip' => is_file($zip) ? $zip : null, 'zip_bytes' => is_file($zip) ? filesize($zip) : null,
                'zip_sha256' => is_file($zip) ? hash_file('sha256', $zip) : null];
            wpBrowserState($lock, $state);
        }
        flock($lock, LOCK_UN);
        fclose($lock);
        $lock = null;
        if ($action === 'download') {
            wpBrowserDownload($state, $base);
            return;
        }
        wpBrowserPage($state['message']."\nAfter downloading, remove this temporary PHP helper through File Manager.", $token, $state['zip'] !== null);
    } catch (Throwable $error) {
        http_response_code(409);
        wpBrowserPage($error->getMessage());
    } finally {
        if (is_resource($lock)) {
            flock($lock, LOCK_UN);
            fclose($lock);
        }
    }
}

if (defined('WP_BROWSER_PACKAGE')) {
    wpBrowserMain();
}
