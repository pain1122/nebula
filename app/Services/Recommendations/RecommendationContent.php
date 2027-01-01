<?php

namespace App\Services\Recommendations;

use App\Services\Content\ArticleSnapshots;
use App\Services\Content\ArticleSourceIdentity;
use App\Services\Content\SharedCatalogConnection;
use Illuminate\Database\Connection;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;
use SensitiveParameter;
use UnexpectedValueException;

final class RecommendationContent
{
    public function __construct(private readonly ArticleSnapshots $articles) {}

    public function input(#[SensitiveParameter] array $input, array $retainedTargets = []): array
    {
        $fields = ['definition', 'translations', 'population', 'limitations', 'sources', 'targets', 'priority'];
        if (array_diff($fields, array_keys($input)) || array_diff(array_keys($input), $fields) || ! is_array($input['definition'] ?? null)) {
            throw new InvalidArgumentException('Invalid recommendation content.');
        }
        $input['definition'] = RuleCondition::fromArray($input['definition'])->definition();
        $input['translations'] = $this->translations($input['translations']);
        foreach (['population', 'limitations'] as $field) {
            $input[$field] = $this->localized($input[$field], 2000);
        }
        if (! is_int($input['priority']) || $input['priority'] < 0 || $input['priority'] > 1000
            || ! is_array($input['sources']) || ! array_is_list($input['sources']) || count($input['sources']) > 20
            || ! is_array($input['targets']) || ! array_is_list($input['targets']) || count($input['targets']) < 1 || count($input['targets']) > 20) {
            throw new InvalidArgumentException('Invalid recommendation content.');
        }
        $sources = [];
        foreach ($input['sources'] as $source) {
            if (! is_array($source) || array_diff(array_keys($source), ['label', 'url'])) {
                throw new InvalidArgumentException('Invalid recommendation source.');
            }
            $url = $this->text($source['url'] ?? null, 2048);
            $parts = parse_url($url);
            if (! filter_var($url, FILTER_VALIDATE_URL) || ($parts['scheme'] ?? null) !== 'https' || empty($parts['host'])
                || isset($parts['user']) || isset($parts['pass'])) {
                throw new InvalidArgumentException('Invalid recommendation source.');
            }
            $sources[] = ['label' => $this->text($source['label'] ?? null, 200), 'url' => $url];
        }
        $targets = [];
        $codec=app(ArticleSourceIdentity::class);
        $retained = collect($retainedTargets)->keyBy(fn($target)=>$this->targetId($target))->all();
        foreach ($input['targets'] as $publicId) {
            if (!is_string($publicId)||isset($targets[$publicId])) throw new InvalidArgumentException('Invalid recommendation target.');
            $ref=$codec->decode($publicId);
            if(isset($retained[$publicId])){$targets[$publicId]=$retained[$publicId];continue;}
            $load=function(?Connection $shared)use($ref,$codec,$publicId) {
                $db=$shared??DB::connection();
                $query=$db->table('articles')->where('public_id',$ref['id'])->whereNull('archived_at');
                $article=($shared===null?$query->sharedLock():$query)->first();
                abort_unless($article!==null&&$article->published_version!==null,409);
                $query=$db->table('article_versions')->where('article_id',$article->id)->where('version',$article->published_version);
                $row=($shared===null?$query->sharedLock():$query)->first();
                abort_unless($row!==null,409);
                $version=$this->articles->version($row,$shared);
                abort_unless(app(\App\Services\Content\ArticleAudienceIndex::class)->languages($version)!==[],409);
                return ['kind'=>'article','id'=>$publicId,'version_id'=>$codec->encode($ref['source'],$row->public_id),
                    'version'=>(int)$row->version,'content_hash'=>$row->content_hash]+($codec->enabled()?['source'=>$ref['source']]:[]);
            };
            $targets[$publicId]=$ref['source']==='central'?app(SharedCatalogConnection::class)->read($load):$load(null);
        }
        ksort($targets, SORT_STRING);

        return ['definition' => $input['definition'], 'translations' => $input['translations'],
            'population' => $input['population'], 'limitations' => $input['limitations'], 'sources' => $sources,
            'targets' => array_values($targets), 'priority' => $input['priority']];
    }

    public function hash(array $value): string
    {
        return hash('sha256', $this->canonical($value));
    }

    public function snapshot(object $row): array
    {
        $value = json_decode($row->content, true, 16, JSON_THROW_ON_ERROR);
        if (! is_array($value) || ! hash_equals($row->content_hash, $this->hash($value))) {
            throw new UnexpectedValueException('Stored recommendation rule is unavailable.');
        }

        return $value;
    }

    /** Historical pre-shared targets are owner-local, even if their bare ULID matches central. */
    public function reference(array $target): array
    {
        $codec=app(ArticleSourceIdentity::class);
        if (!isset($target['source'])) {
            return ['source'=>'local','id'=>$codec->enabled()?$codec->decode($codec->encode('local',$target['id']))['id']:$codec->decode($target['id'])['id']];
        }
        $ref=$codec->decode($target['id']);
        if($target['source']!==$ref['source']) throw new InvalidArgumentException('Recommendation source mismatch.');
        return $ref;
    }

    public function targetId(array $target): string
    {
        $ref=$this->reference($target);
        return app(ArticleSourceIdentity::class)->encode($ref['source'],$ref['id']);
    }

    private function targetVersionId(array $target): string
    {
        $codec=app(ArticleSourceIdentity::class);
        $ref=$this->reference($target);
        if(!isset($target['source'])) return $codec->encode('local',$target['version_id']);
        $version=$codec->decode($target['version_id']);
        if($version['source']!==$ref['source']) throw new InvalidArgumentException('Recommendation version source mismatch.');
        return $codec->encode($ref['source'],$version['id']);
    }

    /** Load publication pins from each owner without sharing local clinical information. */
    public function publishedTargets(iterable $snapshots): Collection
    {
        $ids=['local'=>[],'central'=>[]];$codec=app(ArticleSourceIdentity::class);
        foreach($snapshots as $snapshot) foreach($snapshot['targets'] as $target){
            $ref=$this->reference($target);$ids[$ref['source']][$ref['id']]=true;
        }
        $published=collect();
        foreach($ids as $source=>$native){
            if($native===[]) continue;
            $load=function(?Connection $shared)use($native,$source,$codec){
                $db=$shared??DB::connection();
                $query=$db->table('articles as a')->join('article_versions as v',fn($join)=>$join
                    ->on('v.article_id','=','a.id')->on('v.version','=','a.published_version'))
                    ->whereIn('a.public_id',array_keys($native))->whereNull('a.archived_at');
                if($shared===null)$query->sharedLock();
                return $query->get(['a.public_id as article_id','v.id','v.public_id','v.version','v.content_hash'])
                    ->map(function($row)use($source,$codec){
                        $row->native_version_id=$row->public_id;
                        $row->article_id=$codec->encode($source,$row->article_id);
                        $row->public_id=$codec->encode($source,$row->public_id);
                        $row->source=$source;
                        return $row;
                    })->keyBy('article_id');
            };
            $rows=$source==='central'?app(SharedCatalogConnection::class)->read($load):$load(null);
            $published=$published->union($rows);
        }
        return $published;
    }

    public function targetPinsCurrent(array $snapshot,Collection $published): bool
    {
        if($snapshot['targets']===[])return false;
        foreach($snapshot['targets'] as $target){
            if(($target['kind']??null)!=='article')return false;
            $version=$published->get($this->targetId($target));
            if($version===null||(int)$version->version!==$target['version']||$version->public_id!==$this->targetVersionId($target)
                ||!hash_equals($version->content_hash,$target['content_hash']))return false;
        }
        return true;
    }

    /** Full exact-snapshot verification. Withdrawn central pins are not resurrected. */
    public function targetsCurrent(array $snapshot): bool
    {
        $published=$this->publishedTargets([$snapshot]);
        if(!$this->targetPinsCurrent($snapshot,$published))return false;
        foreach($published as $target){
            $verify=function(?Connection $shared)use($target){
                $db=$shared??DB::connection();
                $query=$db->table('article_versions')->where('public_id',$target->native_version_id);
                $row=($shared===null?$query->sharedLock():$query)->first();
                return $row!==null&&hash_equals($row->content_hash,$target->content_hash)
                    &&app(\App\Services\Content\ArticleAudienceIndex::class)->languages($this->articles->version($row,$shared))!==[];
            };
            if(!($target->source==='central'?app(SharedCatalogConnection::class)->read($verify):$verify(null)))return false;
        }
        return true;
    }
    public function languages(array $value): array
    {
        return array_values(array_filter(['en', 'fa'], fn ($language) => $value['translations'][$language]['title'] !== ''
            && $value['translations'][$language]['explanation'] !== '' && $value['population'][$language] !== '' && $value['limitations'][$language] !== ''));
    }

    private function translations(mixed $input): array
    {
        if (! is_array($input) || array_diff(array_keys($input), ['en', 'fa']) || count($input) !== 2) {
            throw new InvalidArgumentException('Invalid recommendation translations.');
        }
        $value = [];
        foreach (['en', 'fa'] as $language) {
            $row = $input[$language];
            if (! is_array($row) || array_diff(array_keys($row), ['title', 'explanation']) || count($row) !== 2) {
                throw new InvalidArgumentException('Invalid recommendation translations.');
            }
            $value[$language] = ['title' => $this->text($row['title'], 200), 'explanation' => $this->text($row['explanation'], 1000)];
        }

        return $value;
    }

    private function localized(mixed $input, int $limit): array
    {
        if (! is_array($input) || array_diff(array_keys($input), ['en', 'fa']) || count($input) !== 2) {
            throw new InvalidArgumentException('Invalid recommendation text.');
        }

        return ['en' => $this->text($input['en'], $limit), 'fa' => $this->text($input['fa'], $limit)];
    }

    private function text(mixed $value, int $limit): string
    {
        if (! is_string($value) || ! mb_check_encoding($value, 'UTF-8') || mb_strlen($value) > $limit || preg_match('/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/', $value)) {
            throw new InvalidArgumentException('Invalid recommendation text.');
        }

        return trim($value);
    }

    public function canonical(mixed $value): string
    {
        $sort = function ($item) use (&$sort) {
            if (! is_array($item)) {
                return $item;
            }
            if (! array_is_list($item)) {
                ksort($item, SORT_STRING);
            }

            return array_map($sort, $item);
        };

        return json_encode($sort($value), JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }
}
