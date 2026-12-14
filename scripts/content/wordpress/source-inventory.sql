-- WordPress content inventory for the supplied November19 table list.
-- Select the existing WordPress database in phpMyAdmin, then run each SELECT.
-- Export each complete result as CSV with column names; do not export all tables.
-- These statements only read data. They do not import or modify anything.

-- 01-post-types.csv: discover the actual blog/custom types and source statuses.
SELECT post_type, post_status, COUNT(*) AS record_count
FROM `viqmRz74I_posts`
GROUP BY post_type, post_status
ORDER BY post_type, post_status;

-- 02-taxonomies.csv: identify categories/tags/custom and language taxonomies.
SELECT taxonomy, COUNT(*) AS term_count
FROM `viqmRz74I_term_taxonomy`
GROUP BY taxonomy
ORDER BY taxonomy;

-- 03-acf-definitions.csv: stored field/group definitions, including legacy ACF.
-- Keep post_content intact; it describes types/choices/settings for conversion.
-- An empty result does not prove ACF is unused: definitions may live in files.
SELECT ID, post_type, post_status, post_parent, menu_order,
       post_name, post_title, post_excerpt, post_content
FROM `viqmRz74I_posts`
WHERE post_type IN ('acf-field-group', 'acf-field', 'acf')
ORDER BY post_type, post_parent, menu_order, ID;

-- 04-postmeta-keys.csv: names/counts only, without exporting metadata values.
-- This initial scope covers standard blog posts; custom types follow result01.
SELECT pm.meta_key, COUNT(*) AS metadata_rows,
       COUNT(DISTINCT pm.post_id) AS post_count
FROM `viqmRz74I_postmeta` AS pm
INNER JOIN `viqmRz74I_posts` AS p ON p.ID = pm.post_id
WHERE p.post_type = 'post'
GROUP BY pm.meta_key
ORDER BY pm.meta_key;
