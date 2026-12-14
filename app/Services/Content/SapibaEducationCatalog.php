<?php

namespace App\Services\Content;

use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

final class SapibaEducationCatalog
{
    public const ARTICLE_TAG = 'sapiba-education';

    public const CATEGORY_PREFIX = 'sapiba-edu-';

    private const SECTIONS = [
        'pedu' => self::CATEGORY_PREFIX.'pedu',
        'followup' => self::CATEGORY_PREFIX.'followup',
        'discharge' => self::CATEGORY_PREFIX.'discharge',
        'age-and-gender' => self::CATEGORY_PREFIX.'age-and-gender',
        'selfcare' => 'selfcare',
        'human-body' => self::CATEGORY_PREFIX.'human-body',
        'health-calendar' => self::CATEGORY_PREFIX.'health-calendar',
    ];

    public static function scope(Builder $articles, bool $education): Builder
    {
        return $articles->whereExists(fn (Builder $tag) => $tag->selectRaw('1')->from('article_version_terms as education_link')
            ->join('article_terms as education_tag', 'education_tag.id', '=', 'education_link.term_id')
            ->whereColumn('education_link.article_version_id', 'v.id')
            ->where('education_tag.kind', 'tag')->where('education_tag.slug', self::ARTICLE_TAG), not: ! $education);
    }

    public function categoryPage(string $section, ?string $categoryId, string $language): array
    {
        $rootSlug = self::SECTIONS[$section] ?? abort(404);
        $terms = DB::table('article_terms as t')
            ->join('article_term_versions as tv', fn ($join) => $join->on('tv.term_id', '=', 't.id')->on('tv.version', '=', 't.current_version'))
            ->where('t.kind', 'category')->where('t.is_active', true)
            ->where(fn (Builder $query) => $query->where('t.slug', $rootSlug)->orWhere('t.slug', 'like', self::CATEGORY_PREFIX.'%'))
            ->orderBy('t.id')->get(['t.id', 't.public_id', 't.parent_id', 't.slug', 'tv.labels'])->keyBy('id');
        $root = $terms->first(fn ($term) => $term->slug === $rootSlug && $term->parent_id === null);
        if ($root === null) {
            abort_if($categoryId !== null, 404);

            return ['term_id' => null, 'trail' => [], 'children' => []];
        }

        $selected = $categoryId === null ? $root : $terms->firstWhere('public_id', $categoryId);
        abort_unless($selected !== null, 404);
        $trail = [];
        $seen = [];
        $ancestor = $selected;
        while ($ancestor->id !== $root->id) {
            abort_if(isset($seen[$ancestor->id]), 404);
            $seen[$ancestor->id] = true;
            $trail[] = $this->present($ancestor, $language);
            $ancestor = $terms->get($ancestor->parent_id);
            abort_unless($ancestor !== null, 404);
        }

        return [
            'term_id' => $selected->id,
            'trail' => array_reverse($trail),
            'children' => $terms->filter(fn ($term) => $term->parent_id === $selected->id)
                ->map(fn ($term) => $this->present($term, $language))->values()->all(),
        ];
    }

    private function present(object $term, string $language): array
    {
        $labels = json_decode($term->labels, true, flags: JSON_THROW_ON_ERROR);
        $selected = array_key_exists($language, $labels) ? $language : ($language === 'fa' ? 'en' : 'fa');
        abort_unless(is_string($labels[$selected] ?? null), 503);

        return ['id' => $term->public_id, 'slug' => $term->slug, 'label' => $labels[$selected], 'language' => $selected];
    }
}
