-- Run in the same Sapiba WordPress database as article-terms.sql.
-- Export this result as SQL or UTF-8 CSV. Keep the option value intact.
-- The serialized option stores term SEO by taxonomy and term ID.
SELECT option_name, option_value
FROM `viqmRz74I_options`
WHERE option_name = 'wpseo_taxonomy_meta';
