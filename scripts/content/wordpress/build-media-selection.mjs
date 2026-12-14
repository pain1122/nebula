import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

// Produce SELECT text only. Never connects to WordPress or executes SQL.
export function mediaQueries(manifest, batchSize = 5000) {
  if (manifest.purpose !== 'wordpress-editorial-media-lookup'
      || typeof manifest.source_prefix !== 'string'
      || !/^[A-Za-z][A-Za-z0-9_]{0,38}_$/.test(manifest.source_prefix)
      || !Array.isArray(manifest.media_ids) || manifest.media_ids.length < 1
      || manifest.media_ids.length > 15000
      || !manifest.media_ids.every(id => Number.isSafeInteger(id) && id > 0)
      || new Set(manifest.media_ids).size !== manifest.media_ids.length
      || !Number.isInteger(batchSize) || batchSize < 1 || batchSize > 5000) {
    throw new Error('Invalid bounded media manifest or batch size.');
  }
  const ids = [...manifest.media_ids].sort((a, b) => a - b);
  const posts = '`' + manifest.source_prefix + 'posts`';
  const meta = '`' + manifest.source_prefix + 'postmeta`';
  const statements = [];
  for (let offset = 0; offset < ids.length; offset += batchSize) {
    const batch = ids.slice(offset, offset + batchSize);
    const list = [];
    for (let i = 0; i < batch.length; i += 20) list.push('    ' + batch.slice(i, i + 20).join(', '));
    const literalIds = list.join(',\n');
    const suffix = ids.length > batchSize ? '-' + (offset / batchSize + 1) : '';
    statements.push(`-- media-attachments${suffix}.sql: exact referenced IDs, metadata only.
SELECT a.ID, a.post_parent, a.post_mime_type, a.guid,
       a.post_title, a.post_excerpt, a.post_date_gmt, a.post_modified_gmt
FROM ${posts} AS a
WHERE a.ID IN (
${literalIds}
  )
  AND a.post_type = 'attachment'
  AND a.post_status = 'inherit'
  AND a.post_password = ''
ORDER BY a.ID;`);
    statements.push(`-- media-metadata${suffix}.sql: selected paths/alt for the same eligible IDs.
SELECT am.meta_id, am.post_id, am.meta_key, am.meta_value
FROM ${posts} AS a
INNER JOIN ${meta} AS am ON am.post_id = a.ID
WHERE a.ID IN (
${literalIds}
  )
  AND a.post_type = 'attachment'
  AND a.post_status = 'inherit'
  AND a.post_password = ''
  AND am.meta_key IN ('_wp_attached_file', '_wp_attachment_image_alt')
ORDER BY am.post_id, am.meta_id;`);
  }
  return '-- Replacement for the old correlated media query; do not rerun query10.\n'
    + '-- Run/export each SELECT separately in the existing source database.\n'
    + '-- Candidate IDs come from fingerprinted public content/metadata, not all attachments.\n'
    + '-- No source writes, CAST, REGEXP, correlated EXISTS or media file download.\n'
    + '-- Missing/private/nonattachment IDs remain unresolved for local reconciliation.\n\n'
    + statements.join('\n\n') + '\n';
}

function main() {
  const [input, output, rawBatchSize = '5000'] = process.argv.slice(2);
  if (!input || !output || !/^[0-9]+$/.test(rawBatchSize)) {
    throw new Error('Usage: node build-media-selection.mjs manifest.json output.sql [batchSize]');
  }
  const privateRoot = path.resolve('.local/wordpress-import');
  const out = path.resolve(output);
  if (!out.startsWith(privateRoot + path.sep) || path.extname(out) !== '.sql') {
    throw new Error('Output must be a new SQL file inside .local/wordpress-import.');
  }
  if (fs.statSync(input).size > 1024 * 1024) throw new Error('Manifest exceeds1MiB.');
  const manifest = JSON.parse(fs.readFileSync(input, 'utf8'));
  const sql = mediaQueries(manifest, Number(rawBatchSize));
  if (!Array.isArray(manifest.source_files) || !manifest.source_files.length || manifest.source_files.length > 20) {
    throw new Error('Source fingerprints required.');
  }
  for (const source of manifest.source_files) {
    if (typeof source.file !== 'string' || path.basename(source.file) !== source.file
        || !/^[a-f0-9]{64}$/.test(source.sha256) || fs.statSync(source.file).size > 128 * 1024 * 1024) {
      throw new Error('Invalid bounded source fingerprint.');
    }
    const hash = crypto.createHash('sha256').update(fs.readFileSync(source.file)).digest('hex');
    if (hash !== source.sha256) throw new Error('Source changed; prepare a fresh manifest: ' + source.file);
  }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, sql, { flag: 'wx' });
  console.log(JSON.stringify({ generated: output, candidate_ids: manifest.media_ids.length,
    statements: Math.ceil(manifest.media_ids.length / Number(rawBatchSize)) * 2,
    source_execution: false }));
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
