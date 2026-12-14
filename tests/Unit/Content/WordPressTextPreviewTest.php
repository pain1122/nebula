<?php

namespace Tests\Unit\Content;

use App\Services\Content\Import\WordPressTextPreview;
use InvalidArgumentException;
use PHPUnit\Framework\TestCase;

class WordPressTextPreviewTest extends TestCase
{
    public function test_preview_keeps_headings_farsi_and_full_long_text_without_granting_writer_access(): void
    {
        $html = '<h2>عنوان مقاله</h2><p>'.str_repeat('متن آموزشی ', 14000).'</p>';
        $result = (new WordPressTextPreview)->prepare('مقاله', $html);
        $this->assertSame($html, $result['body_html']);
        $this->assertSame('fa', $result['content_language']);
        $this->assertTrue($result['fits_current_writer_bounds']);
        $this->assertFalse($result['publication_authorized']);
        $this->assertFalse($result['media_included']);
        $this->assertSame(substr_count($html, 'آموزشی'), substr_count($result['body_html'], 'آموزشی'));
    }

    public function test_active_content_and_unadmitted_media_are_not_previewed(): void
    {
        $result = (new WordPressTextPreview)->prepare('Title', '<p onclick="bad()">Safe <strong>text</strong></p><script>bad()</script><iframe src="https://invalid.example"></iframe><img src="https://invalid.example/pixel"><a href="javascript:bad()">link</a>');
        $this->assertStringContainsString('<strong>text</strong>', $result['body_html']);
        foreach (['onclick', '<script', '<iframe', '<img', 'javascript:'] as $blocked) {
            $this->assertStringNotContainsString($blocked, $result['body_html']);
        }
    }

    public function test_over_bound_input_is_refused_without_a_truncated_result(): void
    {
        $this->expectException(InvalidArgumentException::class);
        (new WordPressTextPreview)->prepare('Title', str_repeat('a', WordPressTextPreview::MAX_UNITS + 1));
    }

    public function test_entity_expansion_is_checked_after_sanitizing(): void
    {
        $this->expectException(InvalidArgumentException::class);
        (new WordPressTextPreview)->prepare('Title', str_repeat('&', 60000));
    }

    public function test_invalid_utf8_and_control_characters_are_refused(): void
    {
        $this->expectException(InvalidArgumentException::class);
        (new WordPressTextPreview)->prepare('Title', "invalid\0text");
    }
}
