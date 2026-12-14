import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { parseFragment } from "../../../frontend/node_modules/parse5/dist/index.js";
import { BODY_MAPPING_VERSION, normalizeArticleBody } from "./article-body-mapping.mjs";
import { bodyMeasure, htmlShape } from "./corpus-shapes.mjs";
import { inspectElementorBody } from "./elementor-body.mjs";
import { readResult } from "./result-reader.mjs";

const PRIVATE_ROOT = path.resolve(".local/wordpress-import");
const PILOT = ".local/wordpress-import/stabilization-pilot-2026-11-19";
const REVIEW = ".local/wordpress-import/comparison-corpus-2026-11-19";
const [directory, ...rest] = process.argv.slice(2);
const target = path.resolve(directory ?? ".");
assert(
  directory && !rest.length && path.dirname(target) === PRIVATE_ROOT && !fs.existsSync(target),
  "Use a new direct child of .local/wordpress-import.",
);
const sha = (value) => createHash("sha256").update(value).digest("hex");
function readJson(file, hash) {
  const entry = fs.lstatSync(file);
  assert(entry.isFile() && entry.size <= 8 * 1024 * 1024, "Expected a bounded private JSON file.");
  const bytes = fs.readFileSync(file);
  if (hash) assert.equal(sha(bytes), hash, `Evidence fingerprint differs: ${file}`);
  return JSON.parse(bytes);
}
const accepted = readJson(`${PILOT}/closeout.json`);
const review = readJson(`${REVIEW}/closeout.json`);
const anchored = [
  ...accepted.accepted_source_files,
  ...accepted.additional_dependency_bindings,
  ...accepted.evidence,
  ...review.closed_pilot_and_handoff,
  ...review.report_files,
  ...review.source_tools,
];
for (const { file, sha256 } of anchored)
  assert.equal(sha(fs.readFileSync(file)), sha256, `Evidence fingerprint differs: ${file}`);
const ledger = readJson(`${REVIEW}/corpus-rows.json`);
const plan = readJson(`${PILOT}/plan-v3/plan.json`);
const cases = new Map([
  [20951, "paired"],
  [22519, "anchors"],
  [22748, "builder_only"],
  [24535, "paragraphs"],
  [26514, "paired"],
  [29446, "paragraphs"],
]);
for (const id of cases.keys()) {
  const row = ledger.rows.find((entry) => entry.id === id);
  assert(row?.cohort === "other_posts" && !row.flags.includes("shared_option_reference"));
  assert(!plan.profile.pilot_ids.includes(id));
}

const sources = [];
function read(file, table, columns, visit) {
  const observed = readResult(file, { table, columns: columns.split(" ") }, visit);
  assert.deepEqual(
    observed,
    accepted.original_exports.find((entry) => entry.file === file),
  );
  sources.push(observed);
}
const sql = new Map(),
  selectedMeta = new Map();
read(
  "public-content.sql",
  "p",
  "ID post_type post_status post_author post_date post_date_gmt post_modified post_modified_gmt post_name post_title post_excerpt post_content post_parent menu_order guid",
  (row) => {
    if (!cases.has(row.ID)) return;
    assert(!sql.has(row.ID) && row.post_type === "post" && row.post_status === "publish");
    sql.set(row.ID, row);
  },
);
read("content-metadata.sql", "pm", "meta_id post_id meta_key meta_value", (row) => {
  if (!cases.has(row.post_id)) return;
  if (!selectedMeta.has(row.post_id)) selectedMeta.set(row.post_id, []);
  selectedMeta.get(row.post_id).push(row);
});
assert.equal(sql.size, cases.size);
const visible = (html) => bodyMeasure(html).normalized_visible_text;
const origin = plan.profile.source_origin;

function findFieldsInOrder(fields, body) {
  let offset = 0;
  return fields.map(({ path, source_text }) => {
    const at = body.indexOf(source_text, offset);
    if (at !== -1) offset = at + source_text.length;
    return { path, matched_in_order: at !== -1 };
  });
}
const articles = [...cases].map(([id, kind]) => {
  const source = sql.get(id);
  const meta = selectedMeta.get(id) ?? [];
  const savedData = meta.filter((row) => row.meta_key === "_elementor_data");
  assert.equal(savedData.length, 1, `Expected the selected builder record for ${id}.`);
  const sqlText = visible(source.post_content);
  const main = normalizeArticleBody(source.post_content, origin);
  assert(main.text_retained, `SQL text changed for ${id}.`);
  const builder =
    kind === "paired" || kind === "builder_only"
      ? inspectElementorBody(savedData[0].meta_value, origin)
      : null;
  const useBuilder = kind === "builder_only";
  const expected = useBuilder ? builder.source_text : sqlText;
  const body = useBuilder ? builder.html : main.html;
  assert(expected.length > 0 && visible(body) === expected, `Ordered text differs for ${id}.`);
  const paired = kind === "paired" ? findFieldsInOrder(builder.fields, sqlText) : [];
  if (kind === "paired") {
    assert.equal(paired.length, id === 20951 ? 33 : 23);
    assert(
      paired.every((field) => field.matched_in_order),
      `Builder comparison differs for ${id}.`,
    );
  }
  if (useBuilder) {
    assert.equal(source.post_content, "");
    assert.equal(builder.fields.length, 41);
    assert.equal(builder.source_text.length, 38949);
    assert.equal(
      sha(builder.source_text),
      "18bab283aa8a0f13765d99af1af1083b294ffb43c5efb42a2991d6ce668509f8",
    );
    assert(builder.text_retained);
    assert.deepEqual(
      builder.widgets.map(({ widget }) => widget),
      [
        "a6624f4",
        "e4a88b7",
        "4573aca",
        "ce09933",
        "145427a",
        "9a1c2c8",
        "926529a",
        "2b36173",
        "0d6693d",
        "430e391",
        "42d0690",
        "93589dc",
      ],
    );
    assert.deepEqual(
      builder.sources.map(({ query }) => query),
      [
        {
          posts_include_by: ["terms"],
          posts_include_term_ids: ["938"],
          posts_select_date: "exact",
        },
      ],
    );
  }
  if (kind === "paragraphs") {
    assert.equal(main.generated_paragraphs, id === 24535 ? 5 : 3);
    const segments = htmlShape(source.post_content)
      .text.split(/\r?\n(?:[ \t]*\r?\n)+/u)
      .map((part) => part.trim())
      .filter(Boolean);
    const actual = parseFragment(body)
      .childNodes.filter((node) => node.nodeName === "p")
      .map((paragraph) => paragraph.childNodes.map(({ value }) => value).join(""));
    assert(
      actual.length === segments.length && actual.every((text, index) => text === segments[index]),
      `Paragraph text differs for ${id}.`,
    );
  }
  if (kind === "anchors") {
    assert.deepEqual(main.anchors.map(({ reason }) => reason).sort(), [
      "empty_destination",
      "empty_destination",
      "placeholder",
      "placeholder",
      "placeholder",
    ]);
    const realDestinations = htmlShape(source.post_content)
      .links.filter((href) => href && href !== "#")
      .map((href) => new URL(href, origin).href);
    assert.equal(realDestinations.length, 18);
    assert.deepEqual(htmlShape(body).links, realDestinations);
  }
  const holds = new Set([
    ...main.publication_holds,
    ...(builder?.publication_holds ?? []),
    "elementor_layout_review",
  ]);
  if (meta.some((row) => row.meta_key === "enclosure" && row.meta_value))
    holds.add("legacy_enclosure_review");
  return {
    source_id: id,
    case: kind,
    title: source.post_title,
    body_source: useBuilder ? "elementor" : "post_content",
    body_html: body,
    ordered_text_sha256: sha(expected),
    sql_body_sha256: sha(source.post_content),
    builder_row: { meta_id: savedData[0].meta_id, sha256: sha(savedData[0].meta_value) },
    builder_widgets: builder?.widgets ?? [],
    builder_fields:
      builder?.fields.map(({ source_text, html, ...field }) => ({
        ...field,
        source_text_sha256: sha(source_text),
        normalized_html_sha256: sha(html),
      })) ?? [],
    paired_fields: paired,
    widget_controls: builder?.controls ?? [],
    deferred_media: useBuilder ? builder.media : [...main.images, ...(builder?.media ?? [])],
    deferred_widget_queries: builder?.sources ?? [],
    source_anchor_changes: main.anchors,
    generated_paragraphs: main.generated_paragraphs,
    thumbnail_deferred: meta.some(
      (row) => row.meta_key === "_thumbnail_id" && Boolean(row.meta_value),
    ),
    recommendation_option_pointers: [],
    publication_holds: [...holds],
  };
});

const backend = execFileSync(
  "docker",
  [
    "inspect",
    "--format",
    '{{.State.Running}}|{{index .Config.Labels "com.docker.compose.project"}}|{{index .Config.Labels "com.docker.compose.service"}}',
    "checkupino_app",
  ],
  { encoding: "utf8" },
).trim();
assert.equal(backend, "true|checkupino|app");
const articleInputs = articles.map(({ source_id, title, body_html }) => ({
  source_id,
  title,
  body_html,
}));
const payload = JSON.stringify(articleInputs);
assert(Buffer.byteLength(payload) < 2 * 1024 * 1024);
const contract = JSON.parse(
  execFileSync(
    "docker",
    [
      "exec",
      "-i",
      "--user",
      "33:33",
      "--workdir",
      "/var/www",
      "checkupino_app",
      "php",
      "-d",
      "memory_limit=128M",
      "scripts/content/wordpress/validate-body-mapping.php",
    ],
    { input: payload, encoding: "utf8", maxBuffer: 2 * 1024 * 1024, timeout: 20000 },
  ),
);
assert.equal(contract.length, cases.size);
for (const [index, ordinary] of contract.entries()) {
  const candidate = articles[index];
  assert.equal(ordinary.source_id, candidate.source_id);
  assert.equal(ordinary.title, candidate.title);
  assert.equal(sha(visible(ordinary.body_html)), candidate.ordered_text_sha256);
  assert.deepEqual(htmlShape(ordinary.body_html).links, htmlShape(candidate.body_html).links);
  assert.equal(htmlShape(ordinary.body_html).paragraphs, htmlShape(candidate.body_html).paragraphs);
  assert.equal(htmlShape(ordinary.body_html).headings, htmlShape(candidate.body_html).headings);
  assert.equal(htmlShape(ordinary.body_html).lists, htmlShape(candidate.body_html).lists);
}

fs.mkdirSync(target, { mode: 0o700 });
const evidence = {
  scope: "fixed_wordpress_body_mapping_samples_no_apply",
  mapping_version: BODY_MAPPING_VERSION,
  sources,
  pilot_closeout_sha256: sha(fs.readFileSync(`${PILOT}/closeout.json`)),
  corpus_closeout_sha256: sha(fs.readFileSync(`${REVIEW}/closeout.json`)),
  articles,
  ordinary_preparation: contract,
  database_writes: 0,
  activation: false,
};
fs.writeFileSync(path.join(target, "verification.json"), JSON.stringify(evidence, null, 2) + "\n", {
  flag: "wx",
  mode: 0o600,
});
console.log(
  JSON.stringify({
    articles: articles.map((row) => ({
      id: row.source_id,
      case: row.case,
      fields: row.builder_fields.length,
      placeholders: row.source_anchor_changes.length,
      generated_paragraphs: row.generated_paragraphs,
      body_utf16: row.body_html.length,
      holds: row.publication_holds,
    })),
    ordinary_reads: contract.length,
    database_writes: 0,
  }),
);
