<?php
// Standalone synthetic tests: no WordPress/application/database bootstrap.
require __DIR__.'/collect-source-images.php';

function collectorCheck(bool $condition, string $message): void
{
    if (! $condition) {
        throw new RuntimeException($message);
    }
}

function collectorPut(string $file, string $bytes): void
{
    if (! is_dir(dirname($file))) {
        mkdir(dirname($file), 0700, true);
    }
    file_put_contents($file, $bytes);
}

function collectorRun(array $options): array
{
    ob_start();
    try {
        $exit = wpCollectMain($options);
        $text = ob_get_contents();
    } finally {
        ob_end_clean();
    }
    collectorCheck(preg_match('/^Report: (.+)$/m', $text, $match) === 1, 'Report location missing');
    $report = json_decode(file_get_contents(trim($match[1])), true, 32, JSON_THROW_ON_ERROR);
    return [$exit, $report, dirname(trim($match[1]))];
}

function collectorReject(callable $action, string $message): void
{
    try {
        $action();
    } catch (Throwable $error) {
        return;
    }
    throw new RuntimeException($message);
}

try {
    $base = sys_get_temp_dir().'/checkupino-collector-test-'.bin2hex(random_bytes(4));
    $profile = $base.'/profile';
    $main = $base.'/main';
    $pu = $profile.'/wp-content/uploads';
    $mu = $main.'/wp-content/uploads';
    $png = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j3ioAAAAASUVORK5CYII=', true);
    collectorPut($profile.'/wp-load.php', 'synthetic marker, never executed');
    collectorPut($main.'/wp-load.php', 'synthetic marker, never executed');
    collectorPut($pu.'/2023/01/same.png', $png.'profile');
    collectorPut($mu.'/2023/01/same.png', $png.'main');
    collectorPut($mu.'/2023/01/Photo.png', $png);
    collectorPut($mu.'/2023/01/chart.png', $png);
    collectorPut($mu.'/2023/01/amb.png', $png);
    collectorPut($mu.'/2023/01/amb-scaled.png', $png);
    collectorPut($mu.'/2023/01/Diabetes-diagnosis-blood-sugar-level-1024x600.png', $png);
    collectorPut($mu.'/2023/01/fake.jpg', '<?php echo "synthetic-secret-not-an-image";');
    collectorPut($base.'/private.png', $png);
    collectorCheck(symlink($base.'/private.png', $mu.'/2023/01/escape.png'), 'Synthetic symlink unavailable');
    collectorPut($mu.'/2023/01/سالم.png', $png);
    $profileFiles = [['path' => '2023/01/same.png']];
    $mainNames = ['same.png', 'photo.png', 'chart-300x200.png', 'chart-600x400.png',
        'amb-300x200.png', 'Diabetes-diagnosis-blood-sugar-level-1024ب00-300x205.png',
        'escape.png', 'fake.jpg', 'سالم.png'];
    $manifest = ['schema_version' => 1, 'purpose' => 'wordpress-source-image-collection',
        'sites' => ['profile' => ['files' => $profileFiles],
            'main' => ['files' => array_map(static function ($name) { return ['path' => '2023/01/'.$name]; }, $mainNames)]]];
    $mf = $base.'/manifest.json';
    file_put_contents($mf, json_encode($manifest, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
    $options = ['manifest' => $mf, 'profile-root' => $profile, 'main-root' => $main,
        'out' => $base.'/exports', 'allow-originals' => false];
    $before = hash_file('sha256', $mu.'/2023/01/chart.png');
    [$exit, $report, $job] = collectorRun($options);
    collectorCheck($exit === 2 && ! $report['complete'], 'Partial run falsely reported complete');
    collectorCheck($report['counts']['collected_references'] === 6 && $report['counts']['unique_files'] === 5, 'Exact/dedup collection count');
    $map = [];
    foreach ($report['files'] as $row) {
        $map[$row['site'].':'.basename($row['requested_path'])] = $row;
    }
    collectorCheck($map['main:photo.png']['resolution'] === 'case_only' && $map['main:photo.png']['resolved_path'] === '2023/01/Photo.png', 'Case correction');
    collectorCheck($map['main:chart-300x200.png']['resolution'] === 'unique_original_for_missing_resize', 'Original counterpart');
    collectorCheck($map['main:amb-300x200.png']['status'] === 'unresolved', 'Ambiguous original was guessed');
    $typo = $map['main:Diabetes-diagnosis-blood-sugar-level-1024ب00-300x205.png'];
    collectorCheck($typo['status'] === 'unresolved' && count($typo['candidates']) > 0, 'Typo suggestions must not auto-copy');
    collectorCheck($map['main:escape.png']['status'] === 'failed', 'Symlink escaped uploads root');
    collectorCheck($map['main:fake.jpg']['status'] === 'failed', 'PHP disguised as image was copied');
    $limitedIndex = [realpath($mu.'/2023/01') => ['names' => ['Photo.png'], 'complete' => false]];
    $limited = wpCollectResolve(realpath($mu), '2023/01/photo.png', false, $limitedIndex);
    collectorCheck(! isset($limited['absolute']) && ! $limited['directory_listing_complete'], 'Incomplete directory index guessed a correction');
    collectorCheck(hash_file('sha256', $mu.'/2023/01/chart.png') === $before, 'Source bytes changed');
    collectorCheck($map['profile:same.png']['sha256'] !== $map['main:same.png']['sha256'], 'Separate origins merged');
    foreach ($report['files'] as $row) {
        if ($row['status'] === 'collected') {
            collectorCheck($row['admission'] === 'not_scanned_or_imported', 'Collection falsely admitted media');
            collectorCheck(hash_file('sha256', $job.'/'.$row['archive_path']) === $row['sha256'], 'Staged hash mismatch');
        }
    }
    if (class_exists('ZipArchive')) {
        $zip = new ZipArchive;
        collectorCheck($zip->open($job.'/wordpress-source-images.zip') === true, 'Generated ZIP unreadable');
        collectorCheck($zip->numFiles === 6, 'ZIP contains unresolved/partial extras');
        foreach ($report['files'] as $row) {
            if ($row['status'] === 'collected') {
                collectorCheck(hash('sha256', $zip->getFromName($row['archive_path'])) === $row['sha256'], 'Archive hash/Unicode mismatch');
            }
        }
        $zip->close();
    } else {
        collectorCheck($report['bundle_format'] === 'directory', 'ZIP-free fallback');
    }
    // Omitting the opt-in leaves missing thumbnails unresolved, even with an original.
    unset($options['allow-originals']);
    $single = $manifest;
    $single['sites']['main']['files'] = [['path' => '2023/01/chart-300x200.png']];
    file_put_contents($mf, json_encode($single, JSON_THROW_ON_ERROR));
    unset($options['profile-root']);
    [$strictExit, $strict] = collectorRun($options);
    collectorCheck($strictExit === 2 && $strict['counts']['unique_files'] === 0, 'Original opt-in bypass');
    // Complete exact run, then another run: distinct output jobs, no overwrites.
    $single['sites']['main']['files'] = [['path' => '2023/01/same.png']];
    file_put_contents($mf, json_encode($single, JSON_THROW_ON_ERROR));
    [$completeExit, $complete, $one] = collectorRun($options);
    [, , $two] = collectorRun($options);
    collectorCheck($completeExit === 0 && $complete['complete'] && $one !== $two, 'Exclusive jobs/complete status');
    $badOut = $options;
    $badOut['out'] = $main.'/export';
    collectorReject(static function () use ($badOut) { wpCollectMain($badOut); }, 'Public output accepted');
    collectorCheck(! file_exists($main.'/export'), 'Unsafe output created before refusal');
    foreach (['../../wp-config.php', '2023/01/secret.php', '2023/%2e%2e/secret.png'] as $bad) {
        $single['sites']['main']['files'] = [['path' => $bad]];
        file_put_contents($mf, json_encode($single, JSON_THROW_ON_ERROR));
        collectorReject(static function () use ($options) { wpCollectMain($options); }, 'Unsafe manifest accepted');
    }
    collectorPut($mu.'/2023/01/large.png', $png.str_repeat('x', 1024 * 1024));
    $single['sites']['main']['files'] = [['path' => '2023/01/large.png']];
    file_put_contents($mf, json_encode($single, JSON_THROW_ON_ERROR));
    $options['max-file-mb'] = '1';
    [$largeExit, $large, $largeJob] = collectorRun($options);
    collectorCheck($largeExit === 2 && $large['counts']['unique_files'] === 0 && ! is_dir($largeJob.'/files'), 'File cap bypass/partial leak');
    $noNetwork = $options;
    $noNetwork['manifest'] = 'https://example.invalid/not-read.json';
    collectorReject(static function () use ($noNetwork) { wpCollectMain($noNetwork); }, 'Network manifest accepted');
    // Exercise the actual CLI/getopt entry with a quoted-style path containing spaces.
    $single['sites']['main']['files'] = [['path' => '2023/01/same.png']];
    file_put_contents($mf, json_encode($single, JSON_THROW_ON_ERROR));
    $command = [PHP_BINARY];
    if (! class_exists('ZipArchive')) {
        $command[] = '-n';
    }
    $command = array_merge($command, [__DIR__.'/collect-source-images.php', '--manifest='.$mf,
        '--main-root='.$main, '--out='.$base.'/CLI exports with spaces', '--allow-originals']);
    $pipes = [];
    $process = proc_open($command, [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
    collectorCheck(is_resource($process), 'CLI subprocess unavailable');
    fclose($pipes[0]);
    $cliOutput = stream_get_contents($pipes[1]);
    $cliError = stream_get_contents($pipes[2]);
    fclose($pipes[1]);
    fclose($pipes[2]);
    collectorCheck(proc_close($process) === 0 && strpos($cliOutput, 'COMPLETE:') === 0, 'Actual CLI entry failed: '.$cliError);
    echo 'PASS: synthetic exact/case/original/ambiguity/typo/UTF8 collection, separate roots, byte hashes, '.(class_exists('ZipArchive') ? 'ZIP' : 'directory fallback').', exclusive jobs and path/symlink/MIME/size/webroot/remote-input refusals.', PHP_EOL;
} catch (Throwable $error) {
    fwrite(STDERR, 'FAIL: '.$error->getMessage().PHP_EOL);
    exit(1);
}
