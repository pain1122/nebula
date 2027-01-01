<?php

namespace App\Console\Commands;

use App\Services\Content\ArticleAudienceIndex;
use Illuminate\Console\Command;
use Throwable;

final class BackfillArticleAudience extends Command
{
    protected $signature = 'articles:audience-backfill {--apply : Explicitly write only the audience index} {--site-key= : Exact configured installation key}';

    protected $description = 'Verify immutable article versions and populate their language audience projection';

    public function handle(ArticleAudienceIndex $index): int
    {
        $site = $this->option('site-key');
        if (! $this->option('apply') || ! is_string($site) || $site === '' || $site !== config('settings.scope_keys.marketplace_site')) {
            $this->error('Explicit apply and the exact installation key are required; no index was written.');

            return self::FAILURE;
        }

        try {
            $this->info(json_encode(['verified_versions' => $index->backfill(), 'article_history_unchanged' => true], JSON_THROW_ON_ERROR));

            return self::SUCCESS;
        } catch (Throwable) {
            $this->error('Audience backfill refused or rolled back; inspect the version/index integrity before retry.');

            return self::FAILURE;
        }
    }
}
