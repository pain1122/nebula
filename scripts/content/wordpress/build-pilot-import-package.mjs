import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { digest } from "./pilot.mjs";
import { resultFingerprint } from "./result-reader.mjs";

const privateRoot = path.resolve(".local/wordpress-import");
const pilot = path.join(privateRoot, "stabilization-pilot-2026-11-19");
const [directory, actor, ...requested] = process.argv.slice(2);
const output = path.resolve(directory ?? ".");
assert(
  directory && path.dirname(output) === privateRoot && !fs.existsSync(output),
  "Use a new direct child of .local/wordpress-import for the package.",
);
assert(/^[0-7][0-9a-hjkmnp-tv-z]{25}$/.test(actor ?? ""), "Supply a designated admin public ULID.");
assert(
  requested.length >= 1 &&
    requested.length <= 11 &&
    requested.every((id) => /^[1-9][0-9]{0,8}$/.test(id)) &&
    new Set(requested).size === requested.length,
  "Supply distinct pilot post IDs.",
);

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
function read(relative, expected) {
  const file = path.join(pilot, relative);
  const stat = fs.lstatSync(file);
  assert(stat.isFile() && stat.size < 8 * 1024 * 1024, `Invalid evidence file: ${relative}`);
  const bytes = fs.readFileSync(file);
  const sha = sha256(bytes);
  if (expected !== undefined) assert.equal(sha, expected, `Changed evidence file: ${relative}`);
  return { data: JSON.parse(bytes), sha };
}

const handoff = read("handoff-record-2026-11-19.json").data;
const closeout = read("closeout.json", handoff.original_closeout.sha256).data;
const evidence = new Map(closeout.evidence.map(({ file, sha256 }) => [path.resolve(file), sha256]));
function accepted(relative) {
  const expected = evidence.get(path.join(pilot, relative));
  assert(expected, `Missing closed evidence: ${relative}`);
  return read(relative, expected);
}

const plan = accepted("plan-v3/plan.json");
const target = accepted("target-before-v2.json");
const ordinary = accepted("verification-v1/article-contract.json").data;
assert.equal(plan.data.scope, "eleven_article_stabilization_dry_run_no_apply");
assert.equal(plan.data.writes, 0);
assert.equal(target.data.writes, 0);
assert.equal(plan.data.target_snapshot_hash, digest(target.data));
assert.equal(plan.data.profile.source_instance, "sapiba-profile-wordpress");
assert.deepEqual(plan.data.sources, closeout.original_exports);
assert.equal(closeout.original_exports.length, 5);
for (const { file, bytes, sha256 } of closeout.original_exports)
  assert.deepEqual(resultFingerprint(file), { file, bytes, sha256 });

const records = new Map(plan.data.records.map((row) => [row.key, row]));
const decisions = new Map(plan.data.plan.rows.map((row) => [row.key, row]));
const prepared = new Map(ordinary.articles.map((row) => [row.source_id, row]));
const instance = plan.data.profile.source_instance;
const selected = new Map();
function include(key, kind) {
  const row = records.get(key);
  assert(
    row?.kind === kind &&
      !row.draft_holds.length &&
      decisions.get(key)?.status === "new" &&
      row.profile_hash === plan.data.profile_hash,
    `Pilot item is outside the accepted new-draft scope: ${key}`,
  );
  selected.set(key, row);
  return row;
}
for (const sourceId of requested.map(Number).sort((a, b) => a - b)) {
  assert(
    plan.data.profile.pilot_ids.includes(sourceId),
    "A requested post is outside the fixed pilot.",
  );
  const post = include(`${instance}:post:${sourceId}`, "post");
  assert(prepared.get(sourceId)?.stored_read_hash_preserved && post.draft.intent === "draft");
  for (const key of post.draft.term_keys)
    assert.equal(include(key, "category").draft.parent_key, null);
}

const items = [...selected.values()]
  .sort((a, b) => a.kind.localeCompare(b.kind) || a.source_id - b.source_id)
  .map(
    ({
      key,
      kind,
      source_id,
      source_modified_utc,
      source_hash,
      transform_hash,
      publication_holds,
      draft,
    }) => ({
      source_key: key,
      kind,
      source_id,
      source_modified_utc,
      source_hash,
      transform_hash,
      publication_holds,
      draft,
    }),
  );
const manifest = {
  schema_version: 1,
  actor_public_id: actor,
  source_instance: instance,
  export_set_hash: digest(closeout.original_exports),
  profile_hash: plan.data.profile_hash,
  plan_hash: plan.sha,
  initial_target_snapshot_hash: target.sha,
  initial_catalog_revision: target.data.catalog_revision,
  initial_entities_hash: target.data.entities_hash,
  items,
};
const bytes = Buffer.from(JSON.stringify(manifest) + "\n");
assert(bytes.length <= 8 * 1024 * 1024 && items.length <= 15, "Package exceeds the pilot bounds.");
const packageSha256 = sha256(bytes);
fs.mkdirSync(output, { mode: 0o700 });
fs.writeFileSync(path.join(output, `${packageSha256}.json`), bytes, { flag: "wx", mode: 0o600 });
console.log(
  JSON.stringify({
    package_sha256: packageSha256,
    sources: items.map(({ source_key }) => source_key),
    database_writes: 0,
  }),
);
