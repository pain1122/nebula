<?php

namespace App\Services\Content;

use Illuminate\Database\Query\Builder;
use Illuminate\Database\Connection;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

final class SapibaEducationCatalog
{
    private ?Connection $sharedCatalog = null;

    public function forShared(Connection $connection): self
    {
        $reader = clone $this;
        $reader->sharedCatalog = $connection;
        return $reader;
    }

    public const ARTICLE_TAG = 'sapiba-education';

    public const CATEGORY_PREFIX = 'sapiba-edu-';

    private const ADDITIONAL_SECTION = 'additional-topics';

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

    public function categoryPage(Builder $articles, string $section, ?string $categoryId, string $language, bool $strictAudience = false): array
    {
        if ($section === self::ADDITIONAL_SECTION) {
            return $this->additionalPage($articles, $categoryId, $language);
        }

        $rootSlug = self::SECTIONS[$section] ?? abort(404);
        $terms = $this->activeCategories()
            ->where(fn (Builder $query) => $query->where('t.slug', $rootSlug)->orWhere('t.slug', 'like', self::CATEGORY_PREFIX.'%'))
            ->orderBy('t.id')->get(['t.id', 't.public_id', 't.parent_id', 't.slug', 'tv.labels', 'tv.public_id as label_version_id'])->keyBy('id');
        $root = $terms->first(fn ($term) => $term->slug === $rootSlug && $term->parent_id === null);
        if ($root === null) {
            abort_if($categoryId !== null, 404);

            return ['articles' => $articles->whereRaw('1 = 0'), 'trail' => [], 'children' => []];
        }

        if ($strictAudience) {
            // Keep branches with eligible article placements and their ancestors, not empty foreign-language categories.
            $placements = (clone $articles)->join('article_version_terms as audience_placement', 'audience_placement.article_version_id', '=', 'v.id')
                ->select('audience_placement.term_id')->distinct()->pluck('audience_placement.term_id');
            $visible = [$root->id => true];
            foreach ($placements as $termId) {
                $branch = [];
                for ($term = $terms->get($termId); $term !== null && ! isset($branch[$term->id]); $term = $terms->get($term->parent_id)) {
                    $branch[$term->id] = true;
                    if ($term->id === $root->id) {
                        $visible += $branch;
                        break;
                    }
                }
            }
            $terms = $terms->only(array_keys($visible));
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
            'articles' => $this->withPlacement($articles, $selected->id),
            'trail' => array_reverse($trail),
            'children' => $terms->filter(fn ($term) => $term->parent_id === $selected->id)
                ->map(fn ($term) => $this->present($term, $language))->values()->all(),
        ];
    }

    private function additionalPage(Builder $articles, ?string $categoryId, string $language): array
    {
        $terms = $this->activeCategories()->orderBy('t.id')
            ->get(['t.id', 't.public_id', 't.parent_id', 't.slug', 'tv.labels', 'tv.public_id as label_version_id'])->keyBy('id');
        $mainCategoryIds = $this->mainCategoryIds($terms);
        $articles->whereNotExists(fn (Builder $placement) => $placement->selectRaw('1')
            ->from('article_version_terms as main_placement')->whereColumn('main_placement.article_version_id', 'v.id')
            ->whereIntegerInRaw('main_placement.term_id', $mainCategoryIds));

        $placements = (clone $articles)->join('article_version_terms as placement', 'placement.article_version_id', '=', 'v.id')
            ->select('placement.term_id')->distinct()->pluck('placement.term_id');
        $visible = [];
        foreach ($placements as $termId) {
            while (($term = $terms->get($termId)) && ! isset($visible[$termId]) && ! isset($mainCategoryIds[$termId])) {
                $visible[$termId] = true;
                $termId = $term->parent_id;
            }
        }
        $branches = $terms->only(array_keys($visible));
        $selected = $categoryId === null ? null : $branches->firstWhere('public_id', $categoryId);
        abort_if($categoryId !== null && $selected === null, 404);

        $trail = [];
        $seen = [];
        for ($term = $selected; $term !== null; $term = $branches->get($term->parent_id)) {
            abort_if(isset($seen[$term->id]), 404);
            $seen[$term->id] = true;
            $trail[] = $this->present($term, $language);
        }

        if ($selected) {
            $this->withPlacement($articles, $selected->id);
        } else {
            $articles->whereNotExists(fn (Builder $placement) => $placement->selectRaw('1')
                ->from('article_version_terms as placement')->whereColumn('placement.article_version_id', 'v.id')
                ->whereIntegerInRaw('placement.term_id', array_keys($visible)));
        }

        return [
            'articles' => $articles,
            'trail' => array_reverse($trail),
            'children' => $branches->filter(fn ($term) => $branches->get($term->parent_id)?->id === $selected?->id)
                ->map(fn ($term) => $this->present($term, $language))->values()->all(),
        ];
    }

    private function mainCategoryIds(Collection $terms): array
    {
        $children = $terms->filter(fn ($term) => str_starts_with($term->slug, self::CATEGORY_PREFIX))->groupBy('parent_id');
        $pending = $terms->filter(fn ($term) => $term->parent_id === null && in_array($term->slug, self::SECTIONS, true))
            ->values()->all();
        $ids = [];
        while ($pending !== []) {
            $term = array_pop($pending);
            $ids[$term->id] = $term->id;
            foreach ($children->get($term->id, []) as $child) {
                $pending[] = $child;
            }
        }

        return $ids;
    }

    private function activeCategories(): Builder
    {
        return ($this->sharedCatalog ?? DB::connection())->table('article_terms as t')
            ->join('article_term_versions as tv', fn ($join) => $join->on('tv.term_id', '=', 't.id')->on('tv.version', '=', 't.current_version'))
            ->where('t.kind', 'category')->where('t.is_active', true);
    }

    private function withPlacement(Builder $articles, int $termId): Builder
    {
        return $articles->whereExists(fn (Builder $placement) => $placement->selectRaw('1')
            ->from('article_version_terms as placement')->whereColumn('placement.article_version_id', 'v.id')
            ->where('placement.term_id', $termId));
    }

    private function present(object $term, string $language): array
    {
        $labels = app(ArticleDisplayLabels::class)->augment(json_decode($term->labels, true, flags: JSON_THROW_ON_ERROR), $term->label_version_id, $this->sharedCatalog);
        $selected = collect([$language, $language === 'fa' ? 'en' : 'fa', 'en', 'ar'])->first(fn ($key) => is_string($labels[$key] ?? null) && trim($labels[$key]) !== '');
        abort_unless(is_string($labels[$selected] ?? null), 503);

        return ['id' => $term->public_id, 'slug' => $term->slug, 'label' => $labels[$selected], 'language' => $selected];
    }
}
