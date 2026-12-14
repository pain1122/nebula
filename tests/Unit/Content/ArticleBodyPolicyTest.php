<?php

namespace Tests\Unit\Content;

use App\Services\Content\ArticleBodyPolicy;
use App\Services\Content\ArticleRichText;
use App\Services\QuestionnaireRichTextSanitizer;
use InvalidArgumentException;
use PHPUnit\Framework\TestCase;

class ArticleBodyPolicyTest extends TestCase
{
    public function test_lower_writes_do_not_lower_the_stored_read_ceiling(): void
    {
        $policy = new ArticleBodyPolicy(20000, 80000);
        $body = '<p>'.str_repeat('ن', ArticleBodyPolicy::MAX_UTF16_UNITS - strlen('<p></p>')).'</p>';
        $this->assertSame($body, $policy->prepare($body, true));
        $this->assertSame(20000, $policy->limits()['body_utf16_units']);
        $this->expectException(InvalidArgumentException::class);
        $policy->prepare($body);
    }

    public function test_exact_utf16_and_utf8_write_bounds_are_checked_independently(): void
    {
        $policy = new ArticleBodyPolicy(ArticleBodyPolicy::MAX_UTF16_UNITS, 80000);
        $body = str_repeat('ن', 40000);
        $this->assertSame($body, $policy->prepare($body));
        $this->assertSame(80000, strlen($body));
        $this->expectException(InvalidArgumentException::class);
        $policy->prepare($body.'ن');
    }

    public function test_article_text_keeps_tail_past_questionnaire_sanitizer_ceiling(): void
    {
        $body = '<h2>عنوان</h2><p>'.str_repeat('آموزشی ', 20000).' END-OF-FULL-ARTICLE</p>';
        $this->assertGreaterThan(100000, strlen($body));
        $safe = (new ArticleRichText)->sanitize($body, []);
        $this->assertSame($body, $safe);
        $this->assertStringEndsWith('END-OF-FULL-ARTICLE</p>', $safe);
        $this->assertStringNotContainsString('END-OF-FULL-ARTICLE', (new QuestionnaireRichTextSanitizer)->sanitize($body) ?? '');
    }

    public function test_article_media_branch_preserves_long_text_and_exact_manifest(): void
    {
        $id = '01j00000000000000000000001';
        $body = '<p>'.str_repeat('آموزشی ', 20000).'FULL-TAIL</p><figure class="image"><img src="/api/admin/article-media/'.$id.'/content" alt="عنوان"></figure>';
        $safe = (new ArticleRichText)->sanitize($body, [$id]);
        $this->assertStringContainsString('FULL-TAIL</p>', $safe);
        $this->assertSame([$id], (new ArticleRichText)->ids($safe));
        $this->expectException(InvalidArgumentException::class);
        (new ArticleRichText)->sanitize($body, []);
    }

    public function test_rendered_url_expansion_is_bounded_separately(): void
    {
        ArticleBodyPolicy::readable(str_repeat('a', ArticleBodyPolicy::RENDER_UTF16_UNITS), true);
        $this->expectException(InvalidArgumentException::class);
        ArticleBodyPolicy::readable(str_repeat('a', ArticleBodyPolicy::RENDER_UTF16_UNITS + 1), true);
    }

    public function test_ill_formed_unicode_is_refused_before_any_html_parse(): void
    {
        $this->expectException(InvalidArgumentException::class);
        (new ArticleBodyPolicy)->prepare("\xed\xa0\x80");
    }
}
