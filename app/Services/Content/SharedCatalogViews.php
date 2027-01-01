<?php

namespace App\Services\Content;

use InvalidArgumentException;

/**
 * Operator-installed, live MySQL views in a DIFFERENT schema. Grant the hospital reader
 * SELECT on these exact views only; never grant access to the source database or tables.
 * No rows are copied. The view definer is an operator-controlled least-privilege account.
 */
final class SharedCatalogViews
{
    public static function statements(string $source, string $projection): array
    {
        foreach ([$source, $projection] as $schema) {
            if (!preg_match('/\A[a-zA-Z][a-zA-Z0-9_]{0,63}\z/', $schema)
                || in_array(strtolower($schema), ['mysql', 'sys', 'information_schema', 'performance_schema'], true)) {
                throw new InvalidArgumentException('Invalid catalog schema.');
            }
        }
        if (strcasecmp($source, $projection) === 0) throw new InvalidArgumentException('Projection must be separate from source.');
        $src = static fn(string $table): string => "`{$source}`.`{$table}`";
        $pub = static fn(string $view): string => "`{$projection}`.`{$view}`";
        $views = [];
        $views['articles'] = "SELECT a.id,a.public_id,a.slug,a.published_version,a.archived_at,u.name AS author_display_name
            FROM {$src('articles')} a JOIN {$src('article_versions')} v ON v.article_id=a.id AND v.version=a.published_version
            JOIN {$src('users')} u ON u.id=a.author_user_id WHERE a.archived_at IS NULL";
        $views['article_versions'] = "SELECT v.id,v.public_id,v.article_id,v.version,v.schema_version,v.translations,v.health_catalog_version,
            v.health_references,v.source_links,v.content_hash,v.recorded_at,v.presentation,v.audience_language
            FROM {$src('article_versions')} v JOIN {$pub('articles')} a ON a.id=v.article_id AND a.published_version=v.version";
        $views['article_version_terms'] = "SELECT l.id,l.article_version_id,l.term_id,l.term_version_id FROM {$src('article_version_terms')} l
            JOIN {$pub('article_versions')} v ON v.id=l.article_version_id";
        // Include only referenced terms and the ancestors necessary to resolve their published taxonomy paths.
        // UNION DISTINCT also terminates a corrupt parent cycle. Hydration retains the existing exact pin checks.
        $views['article_terms'] = "WITH RECURSIVE visible(id) AS (
            SELECT term_id FROM {$pub('article_version_terms')}
            UNION DISTINCT SELECT tv.parent_id FROM {$src('article_term_versions')} tv JOIN {$pub('article_version_terms')} l ON l.term_version_id=tv.id WHERE tv.parent_id IS NOT NULL
            UNION DISTINCT SELECT t.parent_id FROM {$src('article_terms')} t JOIN visible r ON r.id=t.id WHERE t.parent_id IS NOT NULL
        ) SELECT t.id,t.public_id,t.kind,t.slug,t.current_version,t.parent_id,t.is_active
            FROM {$src('article_terms')} t JOIN visible r ON r.id=t.id";
        $views['article_term_versions'] = "SELECT tv.id,tv.public_id,tv.term_id,tv.version,tv.schema_version,tv.labels,tv.descriptions,tv.is_active,tv.parent_id,tv.recorded_at
            FROM {$src('article_term_versions')} tv JOIN {$pub('article_terms')} t ON t.id=tv.term_id
            WHERE EXISTS (SELECT 1 FROM {$pub('article_version_terms')} l WHERE l.term_version_id=tv.id AND l.term_id=tv.term_id)
            OR (tv.version=t.current_version AND t.is_active=1)";
        $views['article_version_audience_index'] = "SELECT x.article_version_id,x.content_hash,x.audience_en,x.audience_fa,x.audience_ar
            FROM {$src('article_version_audience_index')} x JOIN {$pub('article_versions')} v ON v.id=x.article_version_id";
        $views['article_term_localized_labels'] = "SELECT x.term_version_id,x.language,x.source_sha256,x.label
            FROM {$src('article_term_localized_labels')} x JOIN {$pub('article_term_versions')} tv ON tv.id=x.term_version_id";
        // Media identifiers and checksums only. Bytes are served by the central owner after checking publication/release.
        // Do not expose object keys, scanner receipts, internal actors or private-upload storage.
        $views['article_version_media'] = "SELECT l.id,l.article_id,l.version,l.asset_id,l.checksum_sha256,l.usage,l.language,m.public_id AS asset_public_id,m.mime_type,m.size_bytes,m.width,m.height
            FROM {$src('article_version_media')} l JOIN {$pub('article_versions')} v ON v.article_id=l.article_id AND v.version=l.version JOIN {$src('article_media_assets')} m ON m.id=l.asset_id AND m.checksum_sha256=l.checksum_sha256 WHERE m.purpose='article_editorial'";
        $views['article_media_assets'] = "SELECT m.id,m.public_id,m.purpose,m.mime_type,m.size_bytes,m.checksum_sha256,m.width,m.height
            FROM {$src('article_media_assets')} m WHERE m.purpose='article_editorial' AND m.status='released' AND m.archived_at IS NULL
            AND m.released_at IS NOT NULL AND EXISTS (SELECT 1 FROM {$pub('article_version_media')} l WHERE l.asset_id=m.id AND l.checksum_sha256=m.checksum_sha256)";
        $views['article_import_bindings'] = "SELECT b.article_id,b.source_instance,b.source_id,b.kind FROM {$src('article_import_bindings')} b
            JOIN {$pub('articles')} a ON a.id=b.article_id WHERE b.kind='post' AND b.source_instance IN ('sapiba-edu-wordpress','sapiba-profile-wordpress')";
        $views['catalog_readiness'] = "SELECT CASE WHEN EXISTS (
            SELECT 1 FROM {$src('articles')} a LEFT JOIN {$src('article_versions')} v ON v.article_id=a.id AND v.version=a.published_version
            LEFT JOIN {$src('article_version_audience_index')} x ON x.article_version_id=v.id
            WHERE a.archived_at IS NULL AND a.published_version IS NOT NULL AND (v.id IS NULL OR x.article_version_id IS NULL OR x.content_hash<>v.content_hash)
        ) THEN 0 ELSE 1 END AS ready";
        return array_map(static fn(string $view, string $sql): string => 'CREATE SQL SECURITY DEFINER VIEW '.$pub($view).' AS '.$sql, array_keys($views), array_values($views));
    }
}