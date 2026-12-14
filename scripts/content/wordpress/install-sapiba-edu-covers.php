<?php

use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\DB;

require_once __DIR__.'/apply-sapiba-edu.php';

function installEduCovers(string $stage, array $pack, array $articles): array
{
    $folder = storage_path('app/private/sapiba-thumbnails');
    $indexPath = $folder.'/edu-index.json';
    eduRequire(is_dir($folder) && ! is_link($folder) && is_file($indexPath) && ! is_link($indexPath),
        'The accepted local Edu cover index is missing.');
    $lock = fopen($folder.'/edu-cover-install.lock', 'c');
    eduRequire($lock !== false && flock($lock, LOCK_EX | LOCK_NB), 'Another Edu cover installation is running.');
    try {
        $previous = file_get_contents($indexPath);
        $index = json_decode($previous, true, 12, JSON_THROW_ON_ERROR);
        eduRequire($index['schema_version'] === 1 && $index['source_receipt_sha256'] === $pack['source_receipt_sha256'],
            'The active Edu cover index has different source evidence.');
        foreach ($pack['files'] as $sourceId => $cover) {
            $articleId = $articles[$sourceId];
            $existing = $index['files'][$articleId] ?? null;
            foreach (['id', 'source_id', 'attachment_id', 'width', 'height', 'bytes', 'sha256'] as $field) {
                eduRequire($existing === null || $existing[$field] === $cover[$field], 'An accepted Edu cover differs for post '.$sourceId.'.');
            }
            eduRequire($cover['source_id'] === $sourceId && is_int($cover['attachment_id']) && $cover['attachment_id'] > 0
                && is_array($cover['variants']) && array_is_list($cover['variants']) && count($cover['variants']) <= 2,
                'Invalid cover entry for post '.$sourceId.'.');
            $lastWidth = 0;
            foreach ($cover['variants'] as $size) {
                eduRequire($size['width'] > $lastWidth && $size['width'] < $cover['width'] && $size['bytes'] < $cover['bytes']
                    && $size['height'] === max(1, (int) round($cover['height'] * $size['width'] / $cover['width'])),
                    'Invalid cover proportions for post '.$sourceId.'.');
                $lastWidth = $size['width'];
            }
            foreach ([$cover, ...$cover['variants']] as $size) {
                installEduJpeg($stage, $folder, $size);
            }
            $index['files'][$articleId] = $cover;
        }
        $encoded = json_encode($index, JSON_THROW_ON_ERROR).PHP_EOL;
        eduRequire(strlen($encoded) <= 2 * 1024 * 1024, 'Edu cover index exceeds the reader limit.');
        if ($encoded !== $previous) {
            $rollback = dirname($stage).'/edu-index-before-'.hash('sha256', $previous).'.json';
            if (! is_file($rollback)) {
                $output = fopen($rollback, 'xb');
                eduRequire($output !== false && fwrite($output, $previous) === strlen($previous), 'Could not save the prior Edu cover index.');
                fclose($output);
            }
            eduRequire(hash_file('sha256', $rollback) === hash('sha256', $previous), 'The retained Edu cover index differs.');
            $temp = tempnam($folder, 'edu-index-');
            eduRequire($temp !== false, 'Could not stage the new Edu cover index.');
            try {
                eduRequire(file_put_contents($temp, $encoded) === strlen($encoded) && rename($temp, $indexPath), 'Could not install the new Edu cover index.');
            } finally {
                if (is_file($temp)) {
                    unlink($temp);
                }
            }
        }

        return ['covers' => count($pack['files']), 'active_edu_covers' => count($index['files']),
            'variants' => array_sum(array_map(fn ($cover) => count($cover['variants']), $pack['files'])),
            'index_sha256' => hash('sha256', $encoded), 'previous_index_sha256' => hash('sha256', $previous)];
    } finally {
        flock($lock, LOCK_UN);
        fclose($lock);
    }
}

function installEduJpeg(string $stage, string $folder, array $size): void
{
    eduRequire(is_string($size['id']) && preg_match('/\A[0-7][0-9a-hjkmnp-tv-z]{25}\z/', $size['id'])
        && is_int($size['bytes']) && $size['bytes'] > 0 && $size['bytes'] <= 4 * 1024 * 1024
        && is_string($size['sha256']) && preg_match('/\A[0-9a-f]{64}\z/', $size['sha256']), 'Invalid staged cover file.');
    $filename = $size['id'].'.jpg';
    $source = $stage.'/files/'.$filename;
    $target = $folder.'/'.$filename;
    eduRequire(is_file($source) && ! is_link($source) && filesize($source) === $size['bytes']
        && hash_file('sha256', $source) === $size['sha256'], 'A staged Edu JPEG differs.');
    $shape = getimagesize($source);
    eduRequire($shape !== false && $shape[2] === IMAGETYPE_JPEG && $shape[0] === $size['width'] && $shape[1] === $size['height']
        && $shape[0] <= 1600 && $shape[1] <= 1600, 'A staged Edu JPEG has different dimensions.');
    if (is_file($target)) {
        eduRequire(! is_link($target) && filesize($target) === $size['bytes'] && hash_file('sha256', $target) === $size['sha256'],
            'An installed cover file has different bytes.');

        return;
    }
    $temp = tempnam($folder, 'edu-cover-');
    eduRequire($temp !== false, 'Could not stage an Edu cover file.');
    try {
        eduRequire(copy($source, $temp) && hash_file('sha256', $temp) === $size['sha256'] && rename($temp, $target),
            'Could not install an Edu cover file.');
    } finally {
        if (is_file($temp)) {
            unlink($temp);
        }
    }
}

try {
    $mode = $argv[1] ?? '';
    $digest = $argv[2] ?? '';
    eduRequire(PHP_SAPI === 'cli' && posix_geteuid() === 33 && getcwd() === '/var/www' && $argc === 3
        && in_array($mode, ['--preview', '--all'], true) && preg_match('/\A[0-9a-f]{64}\z/', $digest),
        'Supply --preview or --all and the staged cover manifest SHA-256 inside the local app as UID 33.');
    $stage = '/var/www/'.EDU_STAGE.($mode === '--preview' ? '/preview-covers' : '/covers');
    $file = $stage.'/covers.json';
    eduRequire(is_file($file) && ! is_link($file) && filesize($file) <= 2 * 1024 * 1024, 'The staged Edu cover manifest is missing.');
    $bytes = file_get_contents($file);
    eduRequire(is_string($bytes) && hash_equals($digest, hash('sha256', $bytes)), 'The Edu cover manifest digest differs.');
    $pack = json_decode($bytes, true, 12, JSON_THROW_ON_ERROR);
    eduRequire($pack['schema_version'] === 1 && count($pack['files']) === ($mode === '--preview' ? 3 : 1390)
        && ! isset($pack['files'][22397]), 'Expected the verified Edu source cover set.');
    require '/var/www/vendor/autoload.php';
    $app = require '/var/www/bootstrap/app.php';
    $app->make(Kernel::class)->bootstrap();
    eduRequire($app->environment('local') && parse_url(config('app.url'), PHP_URL_HOST) === 'localhost'
        && config('database.default') === 'mysql' && config('database.connections.mysql.host') === 'db'
        && DB::connection()->getDatabaseName() === 'checkupino', 'Expected the local Checkupino article database.');
    DB::statement('SET TRANSACTION READ ONLY');
    $articles = DB::transaction(fn () => DB::table('article_import_bindings as b')->join('articles as a', 'a.id', '=', 'b.article_id')
        ->where('b.source_instance', EDU_SOURCE)->where('b.kind', 'post')->whereNull('a.archived_at')
        ->whereIn('b.source_id', array_keys($pack['files']))->pluck('a.public_id', 'b.source_id')->all());
    eduRequire(count($articles) === count($pack['files']), 'Finish the native Edu draft load before installing all cover assignments.');
    eduOutput(installEduCovers($stage, $pack, $articles));
} catch (Throwable $error) {
    fwrite(STDERR, ($error instanceof RuntimeException && ! $error instanceof PDOException
        ? $error->getMessage() : 'The Edu cover assignment could not complete.').PHP_EOL);
    exit(1);
}
