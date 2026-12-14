-- Content-only WordPress SELECT exports, based on the November19 inventory.
-- Select the existing source database in phpMyAdmin.
-- Run/export EACH numbered SELECT separately, as UTF8 CSV with headers or SQL.
-- SQL result exports are usable as data; do not restore them as database tables.
-- Compression is useful for content/Elementor JSON. No source writes are made.
-- Scope: public, password-free blog posts + screening definitions/provenance.
-- Attachments are metadata only; actual bytes and media validation come later.

-- 05-public-content: bodies, source IDs/URLs/dates for posts and screenings.
-- No revisions, drafts, scheduled/private/password-protected posts or accounts.
SELECT p.ID, p.post_type, p.post_status, p.post_author,
       p.post_date, p.post_date_gmt, p.post_modified, p.post_modified_gmt,
       p.post_name, p.post_title, p.post_excerpt, p.post_content,
       p.post_parent, p.menu_order, p.guid
FROM `viqmRz74I_posts` AS p
WHERE p.post_type IN ('post', 'screenings')
  AND p.post_status = 'publish'
  AND p.post_password = ''
ORDER BY p.post_type, p.ID;

-- 06-content-metadata: editorial/SEO/Elementor data + known screening ACF.
-- Preserve _elementor_data:796 source posts use it; no CSS/JS caches requested.
SELECT pm.meta_id, pm.post_id, pm.meta_key, pm.meta_value
FROM `viqmRz74I_postmeta` AS pm
INNER JOIN `viqmRz74I_posts` AS p ON p.ID = pm.post_id
WHERE p.post_type IN ('post', 'screenings')
  AND p.post_status = 'publish'
  AND p.post_password = ''
  AND (
    pm.meta_key IN ('_thumbnail_id', '_wp_old_slug', '_wp_old_date', '_wp_page_template', 'enclosure', '_elementor_edit_mode', '_elementor_data', '_elementor_page_settings', '_yoast_wpseo_title', '_yoast_wpseo_metadesc', '_yoast_wpseo_focuskw', '_yoast_wpseo_focuskeywords', '_yoast_wpseo_keywordsynonyms', '_yoast_wpseo_canonical', '_yoast_wpseo_primary_category', '_yoast_wpseo_meta-robots-noindex', '_yoast_wpseo_meta-robots-nofollow')
    OR (p.post_type = 'screenings' AND pm.meta_key IN ('icon', '_icon', 'icon_2', '_icon_2', 'rank', '_rank', 'max_age', '_max_age', 'min_age', '_min_age', 'max_weight', '_max_weight', 'min_weight', '_min_weight', 'max_height', '_max_height', 'min_height', '_min_height', 'gender', '_gender', 'pregnancy', '_pregnancy', 'hypertension', '_hypertension', 'diabetes', '_diabetes', 'cholesterol', '_cholesterol', 'smoking', '_smoking', 'alcohol', '_alcohol', 'diet', '_diet', 'inactivity', '_inactivity', 'disease', '_disease', 'sex', '_sex', 'stress', '_stress', 'insert_descripton_type', '_insert_descripton_type', 'description_button_text', '_description_button_text', 'descripton_link', '_descripton_link', 'insert_danger_type', '_insert_danger_type', 'danger_button_text', '_danger_button_text', 'danger_link', '_danger_link', 'danger_content', '_danger_content', 'insert_frequency_type', '_insert_frequency_type', 'frequency_button_text', '_frequency_button_text', 'frequency_link', '_frequency_link', 'frequency_content', '_frequency_content', 'video_link', '_video_link', 'video_button_text', '_video_button_text', 'description_content', '_description_content', 'description_pdf', '_description_pdf'))
  )
ORDER BY pm.post_id, pm.meta_id;

-- 07-article-terms: all categories/tags, including hierarchy/description.
SELECT t.term_id, t.name, t.slug, t.term_group,
       tt.term_taxonomy_id, tt.taxonomy, tt.description, tt.parent, tt.count
FROM `viqmRz74I_terms` AS t
INNER JOIN `viqmRz74I_term_taxonomy` AS tt ON tt.term_id = t.term_id
WHERE tt.taxonomy IN ('category', 'post_tag')
ORDER BY tt.taxonomy, t.term_id;

-- 08-content-term-links: exact source IDs/order for eligible content.
SELECT tr.object_id, tr.term_taxonomy_id, tr.term_order
FROM `viqmRz74I_term_relationships` AS tr
INNER JOIN `viqmRz74I_posts` AS p ON p.ID = tr.object_id
INNER JOIN `viqmRz74I_term_taxonomy` AS tt
        ON tt.term_taxonomy_id = tr.term_taxonomy_id
WHERE p.post_type IN ('post', 'screenings')
  AND p.post_status = 'publish'
  AND p.post_password = ''
  AND tt.taxonomy IN ('category', 'post_tag')
ORDER BY tr.object_id, tr.term_taxonomy_id;

-- 09-recommendation-options:11 observed ACF repeaters, counters and article IDs.
-- Default ACF options_ storage prefix is a hypothesis until these rows arrive.
-- Exact anchors exclude unrelated option values/credentials. Underscore twins
-- preserve field-key bindings. Site URL/timezone keys support source provenance.
SELECT option_id, option_name, option_value
FROM `viqmRz74I_options`
WHERE option_name IN ('siteurl', 'home', 'permalink_structure',
                      'timezone_string', 'gmt_offset')
   OR option_name REGEXP '^_?options_(blood_pressure|diabetes|blood_fat|addiction|alcohol|physical_activity|stress|hereditary|sex_men|sex_women|pregnancy)(_[0-9]+_article)?$'
ORDER BY option_name, option_id;

-- 10: SUPERSEDED after the source server could not handle the correlated query.
-- Do not rerun the former media query or repeat exports05-09.
-- Read received content/metadata locally and collect exact referenced asset IDs.
-- build-media-selection.mjs generates two source-bound SELECTs from that manifest,
-- with primary-ID conditions and a direct post_id join, without CAST/REGEXP/EXISTS.
-- Current prepared queries: .local/wordpress-import/media-export-2026-11-19.sql
-- A smaller batch size can be supplied to the generator if necessary.
