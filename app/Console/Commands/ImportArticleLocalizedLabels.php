<?php

namespace App\Console\Commands;

use App\Models\User;
use App\Services\Content\ArticleDisplayLabels;
use Illuminate\Console\Command;
use Throwable;

final class ImportArticleLocalizedLabels extends Command
{
    protected $signature = 'articles:localized-label-import {--file=} {--sha256=} {--actor=} {--site-key=} {--apply}';

    protected $description = 'Import reviewed display-only taxonomy translations against exact source versions';

    public function handle(ArticleDisplayLabels $labels): int
    {
        $file = $this->option('file');
        $site = $this->option('site-key');
        try {
            if (! $this->option('apply') || config('settings.hospital_site') === true || ! is_string($site) || $site === '' || $site !== config('settings.scope_keys.marketplace_site')
                || ! is_string($file) || ! is_file($file) || filesize($file) > 5000000) {
                throw new \RuntimeException('Explicit local import scope required.');
            }
            $raw = file_get_contents($file);
            if (! is_string($raw) || ! hash_equals(hash('sha256', $raw), (string) $this->option('sha256'))) {
                throw new \RuntimeException('Reviewed manifest hash mismatch.');
            }
            $manifest = json_decode($raw, true, 24, JSON_THROW_ON_ERROR);
            if (($manifest['schema'] ?? null) !== 'checkupino-taxonomy-label-approved-v1' || ! is_array($manifest['entries'] ?? null)) {
                throw new \RuntimeException('Approved manifest required.');
            }
            $actor = User::query()->where('public_id', (string) $this->option('actor'))->firstOrFail();
            $this->info(json_encode(['inserted_labels' => $labels->importApproved($manifest['entries'], $actor), 'article_history_unchanged' => true], JSON_THROW_ON_ERROR));

            return self::SUCCESS;
        } catch (Throwable) {
            $this->error('Localized label import refused or rolled back; verify manifest, authority and source versions.');

            return self::FAILURE;
        }
    }
}
