-- Sapiba Edu inventory for the sapibair_edu database in phpMyAdmin.
-- Run and export each numbered SELECT separately as UTF-8 CSV with headers.
-- Select the database first and preserve full values in the exported files.

-- 01-edu-site.csv
SELECT option_name, option_value
FROM `4BDCs_options`
WHERE option_name IN ('home', 'siteurl', 'permalink_structure', 'timezone_string', 'gmt_offset')
ORDER BY option_name;

-- 02-edu-content-counts.csv
SELECT post_type, post_status, COUNT(*) AS row_count,
       SUM(CASE WHEN post_password = '' THEN 1 ELSE 0 END) AS password_free_count
FROM `4BDCs_posts`
GROUP BY post_type, post_status
ORDER BY post_type, post_status;

-- 03-edu-terms.csv
SELECT t.term_id, t.name, t.slug, t.term_group, tt.term_taxonomy_id,
       tt.taxonomy, tt.description, tt.parent, tt.count AS source_count
FROM `4BDCs_terms` AS t
INNER JOIN `4BDCs_term_taxonomy` AS tt ON tt.term_id = t.term_id
ORDER BY tt.taxonomy, tt.parent, t.term_id, tt.term_taxonomy_id;

-- 04-edu-article-and-index-titles.csv
SELECT p.ID AS post_id, p.post_type, p.post_name, p.post_title, p.post_parent,
       p.post_date_gmt, p.post_modified_gmt, OCTET_LENGTH(p.post_content) AS body_bytes
FROM `4BDCs_posts` AS p
WHERE p.post_status = 'publish' AND p.post_password = ''
  AND (p.post_type = 'post' OR (p.post_type = 'page' AND p.post_name = 'list'))
ORDER BY p.post_type, p.ID;

-- 05-edu-public-term-links.csv
SELECT tr.object_id, p.post_type, tr.term_taxonomy_id, tr.term_order
FROM `4BDCs_term_relationships` AS tr
INNER JOIN `4BDCs_posts` AS p ON p.ID = tr.object_id
WHERE p.post_status = 'publish' AND p.post_password = ''
ORDER BY tr.object_id, tr.term_taxonomy_id;
