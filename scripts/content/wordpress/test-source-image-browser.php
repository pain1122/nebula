<?php
// HTTP tests run entirely inside a network-none container with synthetic files.
function browserCheck(bool $pass, string $message): void
{
    if (! $pass) {
        throw new RuntimeException($message);
    }
}

function browserPut(string $path, string $bytes): void
{
    if (! is_dir(dirname($path))) {
        mkdir(dirname($path), 0700, true);
    }
    file_put_contents($path, $bytes);
}

function browserRequest(string $url, ?array $data = null): array
{
    $context = stream_context_create(['http' => ['method' => $data === null ? 'GET' : 'POST',
        'ignore_errors' => true, 'timeout' => 10, 'header' => 'Content-Type: application/x-www-form-urlencoded',
        'content' => $data === null ? '' : http_build_query($data)]]);
    $body = file_get_contents($url, false, $context);
    browserCheck($body !== false && isset($http_response_header[0]), 'HTTP request unavailable');
    preg_match('/ ([0-9]{3}) /', $http_response_header[0], $status);
    return [(int) $status[1], $body, implode("\n", $http_response_header)];
}

$server = null;
try {
    $base = sys_get_temp_dir().'/checkupino-browser-test-'.bin2hex(random_bytes(6));
    $public = $base.'/public_html';
    $profile = $public.'/profile';
    $fixtures = $argv[1];
    $token = str_repeat('a', 64);
    $png = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j3ioAAAAASUVORK5CYII=', true);
    foreach ([$public, $profile] as $root) {
        browserPut($root.'/wp-load.php', '<?php throw new RuntimeException("WordPress must never load");');
        browserPut($root.'/wp-content/uploads/2026/01/exact.png', $png);
        browserPut($root.'/wp-content/uploads/2026/01/photo.png', $png.'original');
    }
    browserPut($public.'/main.php', file_get_contents($fixtures.'/main.php'));
    browserPut($profile.'/profile.php', file_get_contents($fixtures.'/profile.php'));
    browserPut($public.'/expired.php', file_get_contents($fixtures.'/expired.php'));
    browserPut($public.'/collect-source-images.php', file_get_contents('/tool/collect-source-images.php'));
    $before = hash_file('sha256', $public.'/wp-content/uploads/2026/01/exact.png');
    $listener = stream_socket_server('tcp://127.0.0.1:0', $errno, $error);
    browserCheck(is_resource($listener), 'Cannot reserve synthetic loopback port');
    $address = stream_socket_get_name($listener, false);
    fclose($listener);
    $command = [PHP_BINARY];
    if (! class_exists('ZipArchive')) {
        $command[] = '-n';
    }
    $command = array_merge($command, ['-S', $address, '-t', $public]);
    $server = proc_open($command, [0 => ['file', '/dev/null', 'r'],
        1 => ['file', $base.'/http.log', 'a'], 2 => ['file', $base.'/http.log', 'a']], $pipes);
    browserCheck(is_resource($server), 'PHP test server unavailable');
    $ready = false;
    for ($i = 0; $i < 100; $i++) {
        $probe = @stream_socket_client('tcp://'.$address, $errno, $error, 0.1);
        if (is_resource($probe)) {
            fclose($probe);
            $ready = true;
            break;
        }
        usleep(20000);
    }
    browserCheck($ready, 'PHP test server did not start');
    $url = 'http://'.$address;
    [$status, $body, $headers] = browserRequest($url.'/main.php');
    browserCheck($status === 200 && strpos($body, 'Temporary export code') !== false
        && strpos($body, $token) === false && strpos($body, $base) === false, 'Initial page disclosed secret or private root');
    browserCheck(stripos($headers, 'Cache-Control: private, no-store') !== false
        && stripos($headers, 'Referrer-Policy: no-referrer') !== false, 'Export response may cache/leak');
    [$status, $body] = browserRequest($url.'/main.php', ['token' => str_repeat('b', 64), 'action' => 'collect']);
    browserCheck($status === 404 && $body === 'Not found.' && ! glob($base.'/checkupino-image-export-*'), 'Unauthorized request created exports');
    [$status] = browserRequest($url.'/main.php?token='.$token);
    browserCheck($status === 200 && ! glob($base.'/checkupino-image-export-*'), 'GET token triggered collection');
    [$status] = browserRequest($url.'/expired.php', ['token' => $token, 'action' => 'collect']);
    browserCheck($status === 410 && ! glob($base.'/checkupino-image-export-*'), 'Expired package collected data');
    [$status] = browserRequest($url.'/collect-source-images.php');
    browserCheck($status === 404, 'Standalone CLI exposed an HTTP entry');
    [$status] = browserRequest($url.'/main.php', ['token' => [$token], 'action' => 'collect']);
    browserCheck($status === 404, 'Malformed authorization accepted');
    [$status] = browserRequest($url.'/main.php', ['token' => $token, 'action' => 'read', 'path' => '/etc/passwd']);
    browserCheck($status === 404, 'Arbitrary action accepted');
    [$status, $body] = browserRequest($url.'/main.php', ['token' => $token, 'action' => 'collect', 'path' => '/etc/passwd', 'root' => '/']);
    browserCheck($status === 200 && strpos($body, 'PARTIAL: 2/3') !== false, 'Fixed image collection failed');
    $states = glob($base.'/checkupino-image-export-*/run-state.json');
    browserCheck(count($states) === 1, 'Expected one private state');
    $state = json_decode(file_get_contents($states[0]), true, 16, JSON_THROW_ON_ERROR);
    $report = json_decode(file_get_contents($state['job'].'/collection-report.json'), true, 32, JSON_THROW_ON_ERROR);
    browserCheck($report['counts']['unique_files'] === 2 && $report['files'][1]['resolution'] === 'unique_original_for_missing_resize'
        && $report['files'][2]['status'] === 'unresolved', 'Unsafe filename resolution');
    browserCheck(! is_dir($public.'/checkupino-image-export') && hash_file('sha256', $public.'/wp-content/uploads/2026/01/exact.png') === $before,
        'Source modified or output public');
    $stateHash = hash_file('sha256', $states[0]);
    browserRequest($url.'/main.php', ['token' => $token, 'action' => 'collect']);
    browserCheck(hash_file('sha256', $states[0]) === $stateHash
        && count(glob(dirname($states[0]).'/wordpress-images-*', GLOB_ONLYDIR)) === 1, 'Repeated POST duplicated collection');
    [$status, $body] = browserRequest($url.'/profile/profile.php', ['token' => $token, 'action' => 'collect']);
    browserCheck($status === 200 && strpos($body, 'PARTIAL: 2/3') !== false
        && count(glob($base.'/checkupino-image-export-*/run-state.json')) === 2, 'Separate site state collided under shared public_html');
    [$status, $body, $headers] = browserRequest($url.'/main.php', ['token' => $token, 'action' => 'download']);
    if (class_exists('ZipArchive')) {
        browserCheck($status === 200 && stripos($headers, 'Content-Type: application/zip') !== false
            && hash('sha256', $body) === $state['zip_sha256'], 'ZIP response integrity failed');
        file_put_contents($state['zip'], 'changed');
        [$status, $body] = browserRequest($url.'/main.php', ['token' => $token, 'action' => 'download']);
        browserCheck($status === 409 && strpos($body, 'ZIP size changed') !== false, 'Changed ZIP served');
    } else {
        browserCheck($status === 409 && strpos($body, 'File Manager') !== false && $report['bundle_format'] === 'directory', 'ZIP-free fallback failed');
    }
    $profileState = array_values(array_diff(glob($base.'/checkupino-image-export-*/run-state.json'), $states))[0];
    file_put_contents($profileState, '{"status":"started"}');
    [$status, $body] = browserRequest($url.'/profile/profile.php', ['token' => $token, 'action' => 'collect']);
    browserCheck($status === 409 && strpos($body, 'Do not repeat') !== false, 'Interrupted collection replayed');
    echo 'PASS: real HTTP authorization/expiry/no-cache, fixed per-site scope, private output, exact/original/missing handling, no repeat, interrupted refusal and '.(class_exists('ZipArchive') ? 'ZIP download/tamper refusal' : 'File Manager directory fallback').'.', PHP_EOL;
} catch (Throwable $error) {
    fwrite(STDERR, 'FAIL: '.$error->getMessage().PHP_EOL);
    exit(1);
} finally {
    if (is_resource($server)) {
        proc_terminate($server);
        proc_close($server);
    }
}
