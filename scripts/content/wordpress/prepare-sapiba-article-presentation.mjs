import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { readResult } from './result-reader.mjs';

// Build the cover lookup for the accepted Sapiba posts and mark their original versions.
const evidence = '.local/wordpress-import/';
const bulk = 'sapiba-bulk-2026-11-20/';
const [output] = process.argv.slice(2);
assert(output, 'Supply a new output JSON path.');

function checkedJson(file, sha256) {
  const data = readFileSync(evidence + file);
  assert.equal(createHash('sha256').update(data).digest('hex'), sha256, `Changed receipt: ${file}`);
  return JSON.parse(data);
}

const acceptance = checkedJson(bulk + 'acceptance.json', '721114e818bb9a71568399b6ead7d18b32061e90999848d5e1ce721e144d6a44');
const rollback = checkedJson(bulk + 'rollback-before.json', '30bed0ee49afc514ee22cfeb892c8940708da100da21033d5909c59ac580f43d').tables;
const pilot = checkedJson('sapiba-linked-publication-2026-11-21/verification.json', '65db4a9baf224057d8517cd5e81b0ea3ae0377c271e05d53710d67a1a855be50');
const targets = new Map(acceptance.records.filter(row => row.kind === 'post')
  .map(row => [row.source_id, { id: row.target.public_id, version: row.version_id }]));
assert.equal(targets.size, 785);
for (const binding of rollback.article_import_bindings.filter(row => row.kind === 'post')) {
  const article = rollback.articles.find(row => row.id === binding.article_id);
  const version = pilot.targets.find(row => row.source_id === binding.source_id);
  assert(version && version.content_hash === binding.target_content_hash);
  assert(!targets.has(binding.source_id));
  targets.set(binding.source_id, { id: article.public_id, version: version.version_id });
}
assert.equal(targets.size, 796);

function read(file, sha256, table, columns, visit) {
  assert.equal(readResult(file, { table, columns: columns.split(' ') }, visit).sha256, sha256, `Changed export: ${file}`);
}

function record(map, key, value) {
  assert(!map.has(key) || map.get(key) === value, `Conflicting metadata for ${key}`);
  map.set(key, value);
}

const thumbnails = new Map(), guids = new Map(), files = new Map();
read('content-metadata.sql', 'ef614ffa009aeb6c945a83789485a29f3bbbf41d12f95ea14e34801bb36ec39f',
  'pm', 'meta_id post_id meta_key meta_value', ({ post_id, meta_key, meta_value }) => {
    if (targets.has(post_id) && meta_key === '_thumbnail_id') record(thumbnails, post_id, Number(meta_value));
  });
const attachmentIds = new Set(thumbnails.values());
read('media-attachments.sql', '4f28ba2358d7b39b4d17ab281c06a8a6a1dff0a0b0efddd27aeffab0746a0aaa',
  'a', 'ID post_parent post_mime_type guid post_title post_excerpt post_date_gmt post_modified_gmt', row => {
    if (!attachmentIds.has(row.ID)) return;
    assert(['image/jpeg', 'image/png', 'image/webp'].includes(row.post_mime_type));
    record(guids, row.ID, row.guid);
  });
read('media-metadata.sql', '8de07da0910eae082f4763994cc8385de640dfaa42fc032305ad2a5f0292c024',
  'am', 'meta_id post_id meta_key meta_value', ({ post_id, meta_key, meta_value }) => {
    if (attachmentIds.has(post_id) && meta_key === '_wp_attached_file') record(files, post_id, meta_value);
  });

const lines = [];
const uploads = '/wp-content/uploads/';
const missing = [];
for (const [source, { id, version }] of [...targets].sort(([a], [b]) => a - b)) {
  const item = { source, version };
  if (thumbnails.has(source)) {
    const attachment = thumbnails.get(source);
    const url = new URL(guids.get(attachment));
    assert(url.origin === 'https://profile.sapiba.ir' && !url.username && !url.password && !url.search && !url.hash);
    assert(url.pathname.startsWith(uploads) && /\.(?:jpe?g|png|webp)$/i.test(url.pathname));
    const path = url.pathname.slice(uploads.length);
    assert.equal(decodeURIComponent(path), files.get(attachment));
    assert(path.split('/').every(part => !/[/\\\u0000-\u001f\u007f]/.test(decodeURIComponent(part))));
    item.thumbnail = path;
  } else {
    missing.push(source);
  }
  lines.push(`  ${JSON.stringify(id)}: ${JSON.stringify(item)}`);
}
assert.deepEqual(missing, [26402, 26514, 26603]);
assert.equal(new Set([...targets.values()].map(row => row.id)).size, targets.size);
writeFileSync(output, `{\n${lines.join(',\n')}\n}\n`, { flag: 'wx' });
console.log(JSON.stringify({ output, posts: targets.size, covers: targets.size - missing.length, missing }));
