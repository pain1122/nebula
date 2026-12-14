import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeArticleBody } from "./article-body-mapping.mjs";
import { htmlShape, meaningful } from "./corpus-shapes.mjs";
import { sourceTime } from "./pilot.mjs";

const root = fileURLToPath(new URL("../../../.local/wordpress-import/", import.meta.url));
const inventory = join(root, "sapiba-edu-inventory-2026-11-28");
const preview = join(root, "sapiba-edu-joined-preview-2026-11-30");
const stage = join(root, "sapiba-edu-remaining-2026-12-01");
const origin = "https://edu.sapiba.ir/";
const digest = (data) => createHash("sha256").update(data).digest("hex");
const eduSlug = (kind, id, value) =>
  /^[a-z0-9][a-z0-9-]{0,148}$/.test(value) && !value.endsWith("-") ? "sapiba-edu-" + value : `sapiba-edu-wp-${kind}-${id}`;
const load = (file) => JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/u, ""));
const input = (name, expected) => {
  const bytes = readFileSync(join(inventory, name));
  assert.equal(digest(bytes), expected, name + " differs from the accepted intake.");
  return bytes.toString("utf8").replace(/^\uFEFF/u, "");
};

// The phpMyAdmin exports double quoted quotes and preserve line breaks inside a value.
function csv(text, projection) {
  const rows = [];
  const token = /"((?:[^"]|"")*)"|([^,"\r\n]*)/y;
  for (let cursor = 0; cursor < text.length;) {
    const row = [];
    for (let i = 0; i < projection.length; i++) {
      token.lastIndex = cursor;
      const field = token.exec(text);
      assert(field, "Malformed Edu CSV field.");
      row.push(field[1] === undefined ? field[2] : field[1].replace(/""/g, '"'));
      cursor = token.lastIndex;
      if (i < projection.length - 1) assert.equal(text[cursor++], ",", "Unexpected Edu CSV projection.");
    }
    if (text[cursor] === "\r") cursor++;
    if (cursor < text.length) assert.equal(text[cursor++], "\n", "Unexpected Edu CSV row boundary.");
    rows.push(row);
  }
  assert.deepEqual(rows.shift(), projection);
  return rows.map((row) => Object.fromEntries(projection.map((column, i) => [column, row[i]])));
}

const acceptedPreview = readFileSync(join(preview, "package.json"));
assert.equal(digest(acceptedPreview), "2b8faf351260c01cb216a83b5a7ab49b8bf156b8f5b1ded8a01b0746d9929a5a");
const original = JSON.parse(acceptedPreview);
const repaired = load(join(preview, "tag-repair-acceptance-2026-12-01.json"));
const applied = load(join(preview, "local-load-acceptance.json"));
assert.equal(repaired.catalog_revision, 6485);
assert.equal(applied.package_sha256, digest(acceptedPreview));
const sourceHashes = { ...original.input_sha256 };
const screen = JSON.parse(input("body-screen-v1.json", sourceHashes["body-screen-v1.json"]));
const taxonomy = JSON.parse(input("edu-taxonomy-review.json", sourceHashes["edu-taxonomy-review.json"]));
const triage = JSON.parse(input("body-triage-v1.json", sourceHashes["body-triage-v1.json"]));
const inventoryPosts = JSON.parse(input("reconciled-inventory.json", sourceHashes["reconciled-inventory.json"])).article_records;
sourceHashes["source-6.csv"] = screen.summary.body_csv_sha256;
sourceHashes["source-7.csv"] = screen.summary.metadata_csv_sha256;
const body = csv(input("source-6.csv", sourceHashes["source-6.csv"]),
  "post_id post_type post_name post_title post_parent post_date_gmt post_modified_gmt menu_order post_excerpt post_content".split(" "));
const metadata = csv(input("source-7.csv", sourceHashes["source-7.csv"]), "meta_id post_id post_type meta_key meta_value".split(" "));
assert.equal(body.length, 1451);
assert.equal(metadata.length, 4601);
assert.equal(new Set(body.map((row) => row.post_id)).size, body.length);
const bodyById = new Map(body.map((row) => [Number(row.post_id), row]));
const inventoryById = new Map(inventoryPosts.map((row) => [Number(row.post_id), row]));

const termKey = (kind, id) => `wp-${kind}:${id}`;
const previewTerms = new Map(original.terms.map((term) => [term.key, term]));
const terms = [{
  key: "education-tag",
  kind: "tag",
  slug: "sapiba-education",
  labels: { fa: repaired.tag.label_fa },
  parent_key: null,
  pinned: { id: repaired.tag.id, version_id: repaired.tag.version_id },
}];
for (const term of taxonomy.taxonomies.filter((term) => term.decision !== "deferred").sort((a, b) => a.path.length - b.path.length)) {
  const key = termKey(term.kind, term.term_id);
  const existing = term.matched_definition;
  const accepted = previewTerms.get(key);
  const pinned = applied.new_terms[key] ?? (existing && { id: existing.id, version_id: existing.version_id });
  const parent_key = term.parent === "0" ? null : termKey("category", term.parent);
  assert(parent_key === null || terms.some((ancestor) => ancestor.key === parent_key), key + " parent missing.");
  assert(term.name.trim() && [...term.name.trim()].length <= 200, key + " title outside the native limits.");
  const nativeSlug = existing?.slug ?? eduSlug(term.kind, term.term_id, term.slug);
  assert(!terms.some((row) => row.slug === nativeSlug && row.kind === term.kind), key + " slug conflict.");
  assert(!accepted || accepted.slug === nativeSlug, key + " differs from the preview slug.");
  terms.push({ key, source_id: Number(term.term_id), source_taxonomy_id: Number(term.term_taxonomy_id),
    kind: term.kind, slug: nativeSlug, labels: { fa: existing?.label ?? term.name.trim() }, parent_key, pinned: pinned || null });
}
assert.equal(terms.length, 118);
assert.equal(terms.filter((term) => term.pinned).length, 9);

const links = new Map();
const termKeys = new Set(terms.map((term) => term.key));
for (const row of taxonomy.article_links.filter((link) => link.article_scope === "farsi_pending_import")) {
  const key = termKey(row.kind, row.wp_term_id);
  assert(termKeys.has(key), "Farsi taxonomy link is outside the mapping.");
  if (!links.has(row.wp_post_id)) links.set(row.wp_post_id, []);
  links.get(row.wp_post_id).push(key);
}
assert.equal(links.size, 1436);
assert.equal([...links.values()].flat().length, 2048);
const seoKeys = { _yoast_wpseo_title: "title", _yoast_wpseo_metadesc: "description", _yoast_wpseo_focuskw: "keywords" };
const seoById = new Map();
for (const row of metadata) {
  const key = seoKeys[row.meta_key];
  if (!key || !row.meta_value.trim() || !links.has(Number(row.post_id))) continue;
  const id = Number(row.post_id);
  const seo = seoById.get(id) ?? {};
  const value = row.meta_value.trim();
  // Yoast substitutions and canonical URL choices remain in the evidence.
  if (/%%|[\x00-\x1f\x7f]/u.test(value) || [...value].length > (key === "title" ? 200 : 1000)) continue;
  assert(!seo[key] || seo[key] === value, "Conflicting SEO values for post " + id);
  seo[key] = value;
  seoById.set(id, seo);
}

const booklet = new Set(triage.farsi_short_booklet_review);
const canonical = new Map(triage.native_reuse_candidates.map((row) => [row.source_id, row.native]));
const held = [];
const posts = [];
const usedSlugs = new Set(original.posts.map((row) => row.draft.slug));
for (const row of screen.articles) {
  const source = bodyById.get(row.id);
  const record = inventoryById.get(row.id);
  assert(source && record && source.post_type === "post" && source.post_title === row.title && source.post_name === row.slug
    && source.post_title === record.post_title && source.post_modified_gmt === record.post_modified_gmt, "Edu body identity differs at " + row.id);
  assert.equal(digest(source.post_content), row.raw_body_sha256, "Edu body digest differs at " + row.id);
  if (row.language.label !== "fa" || row.visible_words === 0 || repaired.drafts[row.id]) continue;
  assert.equal(row.body_source, "classic");
  const mapped = normalizeArticleBody(source.post_content, origin, { wrapPlainText: true });
  const title = source.post_title.trim();
  if (!mapped.text_retained || !meaningful(htmlShape(mapped.html).text) || !meaningful(title)
    || [...title].length > 200 || /[\x00-\x1f\x7f]/u.test(title)
    || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(mapped.html)
    || mapped.html.length > 500000 || Buffer.byteLength(mapped.html) > 2000000) {
    held.push({ id: row.id, reason: "body_or_title_mapping_review", text_retained: mapped.text_retained });
    continue;
  }
  const taxonomyKeys = [...links.get(row.id), "education-tag"];
  assert.equal(new Set(taxonomyKeys).size, taxonomyKeys.length, "Duplicate placement for " + row.id);
  const holds = [...new Set([...row.holds, ...row.flags, ...mapped.publication_holds,
    ...(booklet.has(row.id) ? ["short_booklet_review"] : [])])].sort();
  const summary = htmlShape(source.post_excerpt).text.trim().replace(/\s+/gu, " ");
  const translation = { title, body_html: mapped.html };
  if (summary && [...summary].length <= 1000 && !/[\x00-\x1f\x7f]/u.test(summary)) translation.summary = summary;
  const seo = seoById.get(row.id);
  if (seo) translation.seo = seo;
  let nativeSlug = eduSlug("post", row.id, row.slug);
  if (usedSlugs.has(nativeSlug)) nativeSlug = "sapiba-edu-wp-post-" + row.id;
  assert(!usedSlugs.has(nativeSlug), "Duplicate native slug at " + row.id);
  usedSlugs.add(nativeSlug);
  posts.push({
    source_id: row.id,
    source_body_sha256: row.raw_body_sha256,
    modified_utc: sourceTime(source.post_modified_gmt),
    publication_holds: holds,
    taxonomy_keys: taxonomyKeys,
    canonical_review: canonical.get(row.id) ?? null,
    draft: { slug: nativeSlug, translations: { fa: translation }, intent: "draft" },
  });
}
assert.equal(posts.length + held.length, 1433);
const packet = {
  profile: "sapiba-edu-farsi-remaining-2026-12-01.1",
  source_instance: "sapiba-edu-wordpress",
  baseline_revision: repaired.catalog_revision,
  source_hashes: sourceHashes,
  preview_run: applied.run_id,
  previews: repaired.drafts,
  terms,
  posts,
  held,
};
const bytes = JSON.stringify(packet) + "\n";
const receipt = {
  sha256: digest(bytes), drafts: posts.length, held, terms: terms.length, new_terms: terms.filter((term) => !term.pinned).length,
  term_links: posts.reduce((total, post) => total + post.taxonomy_keys.length, 0), seo: posts.filter((post) => post.draft.translations.fa.seo).length,
};
if (!existsSync(stage)) mkdirSync(stage);
const path = join(stage, "package.json");
if (existsSync(path)) assert.equal(digest(readFileSync(path)), receipt.sha256, "Keep the earlier Edu package as evidence.");
else writeFileSync(path, bytes, { flag: "wx" });
console.log(JSON.stringify(receipt));
