import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeBrowserCollector } from './build-browser-image-collectors.mjs';
import { readResult } from './result-reader.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const project = resolve(here, '../../..');
const intake = join(project, '.local/wordpress-import');
const origin = 'https://profile.sapiba.ir';
const uploads = '/wp-content/uploads/';
const prefix = 'viqmRz74I_';
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const json = (value) => JSON.stringify(value, null, 2) + '\n';
const write = (directory, name, contents) => {
  writeFileSync(join(directory, name), contents, { flag: 'wx', mode: 0o600 });
};

function checkedJson(file, expected) {
  const bytes = readFileSync(file);
  assert.equal(sha(bytes), expected, `Changed source receipt: ${file}`);
  return JSON.parse(bytes);
}

const presentation = checkedJson(join(project, 'app/Services/Content/Import/sapiba-article-presentation.json'),
  '51424b12144d036fb02e7c590de68017e364fab15b47d76ceb52036f19864c99');
const thumbnails = checkedJson(join(intake, 'sapiba-thumbnail-urls-2026-11-21.json'),
  'b45b38763d5b95c09c7660a437e55b2fc0f184db75b1fe96dd50cbaedd1525f6');
const seo = checkedJson(join(intake, 'sapiba-seo-source-check-2026-11-21.json'),
  '1f38a24f388d319cff874497ce315ea868378c7d518ef1d832e163aa4e1a2aba');

const postScope = new Map(Object.entries(presentation).map(([id, row]) => [row.source, { id, ...row }]));
assert.equal(postScope.size, 796);
assert.equal(thumbnails.rows.length, postScope.size);
const postIds = [...postScope.keys()].sort((a, b) => a - b);
const categoryIds = [...seo.scopedCategoryIds];
const tagIds = [];
const terms = readResult(join(project, 'article-terms.sql'), {
  table: prefix + 'postmeta', bare: true,
  columns: 'term_id name slug term_group term_taxonomy_id taxonomy description parent count'.split(' '),
}, (row) => {
  if (row.taxonomy === 'post_tag') tagIds.push(row.term_id);
});
assert.equal(terms.sha256, '753d8d83a386478bcaef8c14cdc4d4db40d6684d50b11fd47b38fb52a80da4b5');
assert.equal(categoryIds.length, 44);
assert.equal(tagIds.length, 49);

function sqlIds(ids) {
  assert(ids.length && ids.every((id) => Number.isSafeInteger(id) && id > 0));
  assert.equal(new Set(ids).size, ids.length);
  const lines = [];
  for (let i = 0; i < ids.length; i += 14) lines.push('    ' + ids.slice(i, i + 14).join(', '));
  return `(\n${lines.join(',\n')}\n  )`;
}

const sqlPosts = sqlIds(postIds);
const sqlCategories = sqlIds(categoryIds);
const sqlTags = sqlIds(tagIds);
const livePost = `p.ID IN ${sqlPosts}\n  AND p.post_type = 'post' AND p.post_status = 'publish' AND p.post_password = ''`;
const scopedTerm = (taxonomy, id) => `((${taxonomy} = 'category' AND ${id} IN ${sqlCategories})\n  OR (${taxonomy} = 'post_tag' AND ${id} IN ${sqlTags}))`;
const table = (name) => '`' + prefix + name + '`';

const extracts = {
  '01-post-contents.sql': `SELECT p.ID, p.post_name, p.post_title, p.post_excerpt, p.post_content,
       p.post_date_gmt, p.post_modified_gmt, p.guid
FROM ${table('posts')} AS p
WHERE ${livePost}
ORDER BY p.ID;`,
  '02-post-metadata.sql': `SELECT pm.meta_id, pm.post_id, pm.meta_key, pm.meta_value
FROM ${table('postmeta')} AS pm
JOIN ${table('posts')} AS p ON p.ID = pm.post_id
WHERE ${livePost}
  AND pm.meta_key IN (
    '_thumbnail_id', '_elementor_edit_mode', '_elementor_data', '_elementor_page_settings',
    '_wp_old_slug', '_wp_page_template', 'enclosure',
    '_yoast_wpseo_title', '_yoast_wpseo_metadesc', '_yoast_wpseo_focuskw',
    '_yoast_wpseo_focuskeywords', '_yoast_wpseo_keywordsynonyms', '_yoast_wpseo_canonical',
    '_yoast_wpseo_primary_category', '_yoast_wpseo_meta-robots-noindex', '_yoast_wpseo_meta-robots-nofollow',
    '_yoast_wpseo_opengraph-title', '_yoast_wpseo_opengraph-description',
    '_yoast_wpseo_twitter-title', '_yoast_wpseo_twitter-description',
    '_yoast_wpseo_schema_page_type', '_yoast_wpseo_schema_article_type'
  )
ORDER BY pm.post_id, pm.meta_id;`,
  '03-categories-and-tags.sql': `SELECT t.term_id, t.name, t.slug, tt.term_taxonomy_id,
       tt.taxonomy, tt.description, tt.parent
FROM ${table('terms')} AS t
JOIN ${table('term_taxonomy')} AS tt ON tt.term_id = t.term_id
WHERE ${scopedTerm('tt.taxonomy', 't.term_id')}
ORDER BY tt.taxonomy, t.term_id;`,
  '04-post-term-links.sql': `SELECT tr.object_id, tr.term_taxonomy_id, tr.term_order, tt.term_id, tt.taxonomy
FROM ${table('term_relationships')} AS tr
JOIN ${table('posts')} AS p ON p.ID = tr.object_id
JOIN ${table('term_taxonomy')} AS tt ON tt.term_taxonomy_id = tr.term_taxonomy_id
WHERE ${livePost}
  AND tt.taxonomy IN ('category', 'post_tag')
ORDER BY tr.object_id, tr.term_taxonomy_id;`,
  '05-yoast-options.sql': `SELECT option_name, option_value
FROM ${table('options')}
WHERE option_name IN ('wpseo_taxonomy_meta', 'wpseo_titles')
ORDER BY option_name;`,
  '06-yoast-indexables-if-present.sql': `SELECT i.id, i.object_type, i.object_sub_type, i.object_id, i.permalink,
       i.title, i.description, i.canonical, i.primary_focus_keyword,
       i.open_graph_title, i.open_graph_description, i.twitter_title, i.twitter_description
FROM ${table('yoast_indexable')} AS i
WHERE (i.object_type = 'post' AND i.object_sub_type = 'post' AND i.object_id IN (
  SELECT p.ID FROM ${table('posts')} AS p
  WHERE ${livePost}
))
OR (i.object_type = 'term' AND ${scopedTerm('i.object_sub_type', 'i.object_id')})
ORDER BY i.object_type, i.object_sub_type, i.object_id, i.id;`,
};

const covers = [];
const missing = [];
const seenPosts = new Set();
for (const row of thumbnails.rows) {
  const post = postScope.get(row.id);
  assert(post && !seenPosts.has(row.id));
  seenPosts.add(row.id);
  if (!post.thumbnail) {
    assert(!row.guid && !row.attachment_ids.length);
    missing.push(row.id);
    continue;
  }
  assert.equal(row.guid && new URL(row.guid).href, origin + uploads + post.thumbnail);
  assert.deepEqual(row.file_paths, [decodeURIComponent(post.thumbnail)]);
  assert(row.attachment_ids.length === 1 && Number.isSafeInteger(row.attachment_ids[0])
    && ['image/jpeg', 'image/png', 'image/webp'].includes(row.mime));
  const [path] = row.file_paths;
  assert(/^\d{4}\/\d{2}\/[^/\\:\x00-\x1f\x7f]+\.(?:jpe?g|png|webp)$/i.test(path));
  covers.push({ source_id: row.id, article_id: post.id, attachment_id: row.attachment_ids[0], relative_path: path,
    archive_path: 'files/profile/wp-content/uploads/' + path, mime: row.mime });
}
assert.equal(seenPosts.size, postScope.size);
assert.deepEqual(missing.sort((a, b) => a - b), [26402, 26514, 26603]);
assert.equal(covers.length, 793);
assert.equal(new Set(covers.map((row) => row.relative_path.normalize('NFC').toLowerCase())).size, covers.length);
covers.sort((a, b) => a.source_id - b.source_id);

const packageId = randomBytes(8).toString('hex');
const token = randomBytes(32).toString('hex');
const now = new Date();
const expires = Math.floor(now.getTime() / 1000) + 72 * 3600;
const expiresTehran = new Date(expires * 1000).toLocaleString('en-GB', { timeZone: 'Asia/Tehran' });
const directory = join(intake, `sapiba-source-kits-${packageId}`);
const data = join(directory, 'metadata-and-contents');
const thumb = join(directory, 'thumbnails');
const upload = join(thumb, 'upload');
mkdirSync(directory, { recursive: false, mode: 0o700 });
for (const folder of [data, thumb, upload]) mkdirSync(folder, { mode: 0o700 });

const sqlHashes = {};
for (const [filename, sql] of Object.entries(extracts)) {
  const contents = '-- Sapiba source database. Read-only SELECT for the accepted corpus.\n' + sql + '\n';
  write(data, filename, contents);
  sqlHashes[filename] = sha(contents);
}
write(data, 'README.txt', [
  'Sapiba metadata and contents collection',
  '',
  'Open phpMyAdmin in DirectAdmin and select the original WordPress database used for article-terms.sql.',
  'In the SQL tab, run scripts 01 through 05 separately. Export each full result as UTF-8 CSV with headers or SQL.',
  'Name each export after its script. Keep full post bodies, Elementor values and serialized Yoast options intact.',
  'Run 06 if the viqmRz74I_yoast_indexable table is present. Its stored index data is separate from authored overrides.',
  'Report empty results and any unavailable table by script name. Send the result files together.',
  '',
  'Scope: 796 accepted source posts, 44 imported category IDs, the 49 recorded tag IDs and current category/tag links for those posts.',
  'Post queries require published, password-free posts. The two Yoast options contain term overrides and shared SEO templates.',
  'The taxonomy option may include other term IDs. During intake only the export scope will be considered.',
  'These scripts select data. Run them from the SQL tab and use the result Export action.',
].join('\n') + '\n');
write(data, 'source-scope.json', json({ source: origin, post_ids: postIds, imported_category_ids: categoryIds,
  recorded_tag_ids: tagIds, source_snapshot: seo.sources, queries_sha256: sqlHashes }));

const core = readFileSync(join(here, 'collect-source-images.php'), 'utf8');
const template = readFileSync(join(here, 'source-image-browser.template.php'), 'utf8');
const filenameMarker = "wordpress-'.WP_BROWSER_SITE.'-images.zip";
const originalsMarker = "'allow-originals' => false, ";
assert.equal(template.split(filenameMarker).length, 2);
assert.equal(template.split(originalsMarker).length, 2);
const parts = [];
const filesPerPart = 80;
for (let offset = 0; offset < covers.length; offset += filesPerPart) {
  const partNumber = String(parts.length + 1).padStart(2, '0');
  const batchId = randomBytes(8).toString('hex');
  const archive = `sapiba-thumbnails-${partNumber}.zip`;
  const filename = `checkupino-thumbs-${partNumber}-${batchId}.php`;
  const part = covers.slice(offset, offset + filesPerPart);
  const manifest = { schema_version: 1, purpose: 'wordpress-source-image-collection',
    sites: { profile: { origin, files: part.map((row) => ({ path: row.relative_path })) } } };
  const helper = makeBrowserCollector({ core, template: template.replace(filenameMarker, archive).replace(originalsMarker, ''),
    manifest, site: 'profile', packageId: batchId, token, expires });
  write(upload, filename, helper);
  parts.push({ archive, filename, url: new URL(filename, origin + '/').href, files: part.length,
    helper_sha256: sha(helper), manifest_sha256: sha(JSON.stringify(manifest)) });
  for (const row of part) row.archive = archive;
}
write(thumb, 'thumbnail-index.json', json({ source: origin, posts: postScope.size, missing_thumbnail_source_ids: missing,
  timestamp_utc: now.toISOString(), parts, files: covers }));
write(thumb, 'README.txt', [
  'Sapiba original thumbnail collection',
  '',
  'Extract this kit on your computer. In DirectAdmin File Manager, upload only the PHP files from upload/ into the',
  'profile.sapiba.ir WordPress folder that contains wp-load.php and wp-content/uploads.',
  'Open each link below in order. Paste the code from the separate thumbnail-access.txt file and select Collect images.',
  'Use Download ZIP for each completed part. Wait for each part before starting another.',
  '',
  ...parts.map(({ archive, files, url }) => `${archive} (${files} files) ${url}`),
  '',
  'If PHP ZIP is unavailable, compress the displayed private job folder in File Manager and use the matching archive name.',
  'Send all archives, including any PARTIAL result, with their collection-report.json files inside.',
  'Each part has its own private folder and progress file. If a run is interrupted, send the displayed error or run-state.json.',
  'Remove the uploaded PHP helpers through File Manager after downloading. Keep the private job folders until the archives are verified.',
  '',
  `The code expires ${expiresTehran} Asia/Tehran. The private copy of the code stays on your computer.`,
  'The thumbnail index maps source posts and native article IDs to archive paths for local intake. Actual casing is recorded in each report.',
  'Collection limits per part are 128 MiB total and 32 MiB per file. These are original upload files with no resizing.',
].join('\n') + '\n');
write(directory, 'thumbnail-access.txt', [
  'Private thumbnail collection access',
  `Temporary export code: ${token}`,
  `Expires: ${expiresTehran} Asia/Tehran`,
  'Paste this code in the File Manager helper pages. Keep this text file on your computer.',
].join('\n') + '\n');
write(directory, 'package-receipt.json', json({ package_id: packageId, issued_utc: now.toISOString(),
  expires_utc: new Date(expires * 1000).toISOString(), origin, post_count: postScope.size, category_count: categoryIds.length,
  tag_count: tagIds.length, thumbnails: covers.length, missing_thumbnail_source_ids: missing, queries_sha256: sqlHashes,
  core_sha256: sha(core), template_sha256: sha(template), parts, remote_execution: false }));
console.log(JSON.stringify({ directory, sql_files: Object.keys(extracts).length, posts: postScope.size,
  categories: categoryIds.length, source_tags: tagIds.length, thumbnails: covers.length, archive_parts: parts.length, expires_tehran: expiresTehran }));
