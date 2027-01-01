<?php

namespace Tests\Unit\Content;

use App\Services\Content\ArticleAudience;
use App\Services\Content\ArticleContent;
use Illuminate\Validation\ValidationException;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\IsolatedArticleApplication;
use Tests\TestCase;

class ArticleAudienceTest extends TestCase
{
    use IsolatedArticleApplication;

    private function translation(string $title): array
    {
        return ['title' => $title, 'summary' => 'Summary', 'body_html' => '<p>Meaningful content.</p>'];
    }

    public function test_explicit_audience_is_hash_bound_and_independent_of_retained_translations(): void
    {
        $content = app(ArticleContent::class);
        $audience = app(ArticleAudience::class);
        $translations = ['en' => $this->translation('English'), 'fa' => $this->translation('Farsi'), 'ar' => $this->translation('Arabic')];
        $hashes = [];
        foreach (ArticleAudience::LANGUAGES as $language) {
            $input = ['translations' => $translations, 'audience_language' => $language];
            $prepared = $content->prepare($input);
            self::assertSame(4, $prepared['schema_version']);
            self::assertSame($language, $prepared['audience_language']);
            self::assertSame(ArticleAudience::LANGUAGES, $content->publishableLanguages($prepared));
            self::assertSame([$language], $audience->eligibleLanguages($prepared));
            self::assertSame($prepared, $content->prepare($input, 4));
            $hashes[] = $content->hash($prepared);
        }
        self::assertCount(3, array_unique($hashes));
    }

    public function test_missing_selected_translation_is_ineligible_even_with_complete_other_language(): void
    {
        $content = app(ArticleContent::class);
        $prepared = $content->prepare(['audience_language' => 'ar', 'translations' => [
            'en' => $this->translation('English'), 'ar' => ['title' => 'Arabic', 'body_html' => '<p>&nbsp;</p>'],
        ]]);
        self::assertSame(['en'], $content->publishableLanguages($prepared));
        self::assertSame([], app(ArticleAudience::class)->eligibleLanguages($prepared));
    }

    public function test_legacy_contract_keeps_bilingual_eligibility_and_never_adds_a_new_hash_field(): void
    {
        $content = app(ArticleContent::class);
        $audience = app(ArticleAudience::class);
        foreach ([1, 2, 3] as $schema) {
            $input = ['translations' => ['en' => $this->translation('English'), 'fa' => $this->translation('Farsi')]];
            if ($schema === 3) {
                $input['presentation'] = ['publication' => null];
            }
            $prepared = $content->prepare($input, $schema);
            $hash = $content->hash($prepared);
            self::assertArrayNotHasKey('audience_language', $prepared);
            self::assertSame(['en', 'fa'], $audience->eligibleLanguages($prepared));
            self::assertSame($hash, $content->hash($prepared));
        }
    }

    public function test_v4_media_canonicalizes_arabic_without_expanding_legacy_alt_fields(): void
    {
        $content = app(ArticleContent::class);
        $asset = ['id' => '01aaaaaaaaaaaaaaaaaaaaaaaa', 'checksum_sha256' => str_repeat('a', 64), 'mime_type' => 'image/jpeg',
            'size_bytes' => 50, 'width' => 10, 'height' => 10];
        $presentation = ['publication' => null, 'thumbnail' => ['asset' => $asset, 'alt' => ['ar' => 'Arabic alt']],
            'inline' => [['asset' => $asset, 'language' => 'ar']]];
        $translation = $this->translation('Arabic');
        $translation['body_html'] .= '<figure class="image"><img src="/api/admin/article-media/'.$asset['id'].'/content" alt="Arabic alt"></figure>';
        $prepared = $content->prepare(['audience_language' => 'ar', 'translations' => ['ar' => $translation],
            'presentation' => $presentation], 4, true);
        self::assertSame(['en' => '', 'fa' => '', 'ar' => 'Arabic alt'], $prepared['presentation']['thumbnail']['alt']);
        self::assertSame('ar', $prepared['presentation']['inline'][0]['language']);
        $this->expectException(ValidationException::class);
        $content->prepare(['presentation' => $presentation], 3, true);
    }

    public function test_v4_rejects_an_inline_manifest_for_a_missing_translation(): void
    {
        $asset = ['id' => '01aaaaaaaaaaaaaaaaaaaaaaaa', 'checksum_sha256' => str_repeat('a', 64), 'mime_type' => 'image/jpeg',
            'size_bytes' => 50, 'width' => 10, 'height' => 10];
        $this->expectException(ValidationException::class);
        app(ArticleContent::class)->prepare(['audience_language' => 'en', 'translations' => ['en' => $this->translation('English')],
            'presentation' => ['publication' => null, 'inline' => [['asset' => $asset, 'language' => 'ar']]]], 4, true);
    }

    public static function invalidAudiences(): array
    {
        return [
            'missing explicit audience' => [[], 4],
            'unsupported locale' => [['audience_language' => 'de'], null],
            'case alias' => [['audience_language' => 'AR'], null],
            'null' => [['audience_language' => null], null],
            'multi-audience array' => [['audience_language' => ['ar', 'fa']], null],
            'v3 cannot add audience' => [['audience_language' => 'ar', 'presentation' => ['publication' => null]], 3],
            'legacy Arabic without explicit audience' => [['translations' => ['ar' => ['title' => 'Arabic']]], null],
        ];
    }

    #[DataProvider('invalidAudiences')]
    public function test_invalid_or_downgraded_audience_is_rejected(array $input, ?int $schema): void
    {
        $this->expectException(ValidationException::class);
        app(ArticleContent::class)->prepare($input, $schema);
    }
}
