<?php

// Verify the fixed Sapiba archives and copy their raster data into private staging.
function sapibaThumbCheck(bool $condition, string $message): void
{
    if (! $condition) {
        throw new RuntimeException($message);
    }
}

function sapibaThumbWrite(string $path, string $bytes): void
{
    $handle = fopen($path, 'xb');
    sapibaThumbCheck($handle !== false, 'Could not create a new staging file.');
    try {
        sapibaThumbCheck(fwrite($handle, $bytes) === strlen($bytes) && fflush($handle), 'Could not write the complete staging file.');
    } finally {
        fclose($handle);
    }
}

try {
    sapibaThumbCheck(PHP_SAPI === 'cli' && count($argv) === 5, 'Supply the archive directory, thumbnail index, article lookup and private output directory.');
    [, $input, $indexFile, $lookupFile, $output] = $argv;
    $indexBytes = file_get_contents($indexFile);
    $index = json_decode($indexBytes, true, flags: JSON_THROW_ON_ERROR);
    $lookup = json_decode(file_get_contents($lookupFile), true, flags: JSON_THROW_ON_ERROR);
    sapibaThumbCheck(count($index['parts']) === 10 && count($index['files']) === 793 && count($lookup) === 796
        && $index['source'] === 'https://profile.sapiba.ir', 'Unexpected Sapiba thumbnail scope.');
    sapibaThumbCheck(is_dir($output) && ! is_link($output) && mkdir($output.'/source', 0700), 'Use a fresh private staging directory.');
    $expected = [];
    $seenArticles = [];
    foreach ($index['files'] as $file) {
        $id = $file['article_id'];
        $article = $lookup[$id] ?? [];
        $path = $file['archive_path'];
        sapibaThumbCheck(preg_match('/\A[0-7][0-9a-hjkmnp-tv-z]{25}\z/', $id) === 1 && ! isset($seenArticles[$id])
            && ($article['source'] ?? null) === $file['source_id'] && isset($article['thumbnail'])
            && rawurldecode($article['thumbnail']) === $file['relative_path']
            && $path === 'files/profile/wp-content/uploads/'.$file['relative_path']
            && in_array($file['mime'], ['image/jpeg', 'image/png', 'image/webp'], true)
            && ! isset($expected[$file['archive']][$path]), 'A thumbnail index entry is outside the accepted mapping.');
        $seenArticles[$id] = true;
        $expected[$file['archive']][$path] = $file;
    }

    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $archives = [];
    $files = [];
    foreach ($index['parts'] as $partNumber => $part) {
        $name = sprintf('sapiba-thumbnails-%02d.zip', $partNumber + 1);
        sapibaThumbCheck($name === $part['archive'] && isset($expected[$name]), 'Unexpected archive part.');
        $archiveFile = $input.'/'.$name;
        $archiveBytes = filesize($archiveFile);
        sapibaThumbCheck(is_file($archiveFile) && ! is_link($archiveFile) && $archiveBytes > 0 && $archiveBytes <= 140 * 1024 * 1024,
            'Archive is outside the collection size limit: '.$name);
        $zip = new ZipArchive;
        sapibaThumbCheck($zip->open($archiveFile, ZipArchive::RDONLY | ZipArchive::CHECKCONS) === true, 'Could not open '.$name.'.');
        try {
            $partFiles = $expected[$name];
            $reportBytes = $zip->getFromName('collection-report.json', 262145);
            sapibaThumbCheck(is_string($reportBytes) && strlen($reportBytes) <= 262144, 'Archive report is missing or too large: '.$name);
            $report = json_decode($reportBytes, true, flags: JSON_THROW_ON_ERROR);
            sapibaThumbCheck($report['collector_sha256'] === $part['helper_sha256'] && $report['manifest_sha256'] === $part['manifest_sha256']
                && $report['schema_version'] === 1 && $report['complete'] === true && $report['allow_originals'] === false
                && count($report['files']) === $part['files'] && count($partFiles) === $part['files'] && $zip->numFiles === count($partFiles) + 1,
                'Archive does not match the collected batch: '.$name);
            $total = 0;
            foreach ($report['files'] as $row) {
                $path = $row['archive_path'] ?? '';
                $file = $partFiles[$path] ?? null;
                sapibaThumbCheck($file !== null && $row['status'] === 'collected' && $row['resolution'] === 'exact'
                    && $row['requested_path'] === $file['relative_path'] && $row['resolved_path'] === $file['relative_path']
                    && $row['site'] === 'profile' && $row['mime_header'] === $file['mime'], 'Unexpected collected file in '.$name.'.');
                $stat = $zip->statName($path);
                $length = $row['bytes'];
                sapibaThumbCheck($stat !== false && is_int($length) && $length > 0 && $length <= 32 * 1024 * 1024 && $stat['size'] === $length
                    && ($total += $length) <= 128 * 1024 * 1024, 'Archive entry exceeds collection bounds: '.$name);
                $bytes = $zip->getFromName($path, $length + 1);
                sapibaThumbCheck(is_string($bytes) && strlen($bytes) === $length && hash_equals($row['sha256'], hash('sha256', $bytes)),
                    'Thumbnail bytes differ from the collection report for post '.$file['source_id'].'.');
                $image = @getimagesizefromstring($bytes);
                sapibaThumbCheck($image !== false && $image['mime'] === $file['mime'] && $finfo->buffer(substr($bytes, 0, 65536)) === $file['mime']
                    && min($image[0], $image[1]) >= 1 && max($image[0], $image[1]) <= 8192 && $image[0] * $image[1] <= 16777216,
                    'Raster format or dimensions are outside the intake bounds for post '.$file['source_id'].'.');
                sapibaThumbWrite($output.'/source/'.$file['article_id'], $bytes);
                $files[$file['article_id']] = ['source_id' => $file['source_id'], 'attachment_id' => $file['attachment_id'], 'archive' => $name,
                    'mime' => $file['mime'], 'bytes' => $length, 'sha256' => $row['sha256'], 'width' => $image[0], 'height' => $image[1]];
                unset($partFiles[$path]);
            }
            sapibaThumbCheck($partFiles === [] && $total === $report['counts']['bytes'], 'Archive coverage differs: '.$name);
            $archives[] = ['name' => $name, 'files' => $part['files'], 'sha256' => hash_file('sha256', $archiveFile), 'bytes' => $archiveBytes];
        } finally {
            $zip->close();
        }
    }
    sapibaThumbCheck(count($files) === 793, 'The received archives do not cover the thumbnail index.');
    sapibaThumbWrite($output.'/verified-originals.json', json_encode(['thumbnail_index_sha256' => hash('sha256', $indexBytes),
        'archives' => $archives, 'files' => $files], JSON_THROW_ON_ERROR | JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES).PHP_EOL);
    echo json_encode(['verified_archives' => count($archives), 'verified_thumbnails' => count($files),
        'formats' => array_count_values(array_column($files, 'mime'))], JSON_THROW_ON_ERROR).PHP_EOL;
} catch (Throwable $error) {
    fwrite(STDERR, $error->getMessage().PHP_EOL);
    exit(1);
}
