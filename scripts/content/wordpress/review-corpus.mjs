import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { readResult, resultFingerprint } from "./result-reader.mjs";
import { convertBody, digest, entityKey, groupsFromOptions, sourceTime } from "./pilot.mjs";
import {
  bodyMeasure,
  builderWidgets,
  htmlShape,
  meaningful,
  scanBody,
  slug,
} from "./corpus-shapes.mjs";

// Review the received snapshot only. Keep report data private and the accepted pilot immutable.
const reviewVersion = "sapiba-corpus-review-2026-11-19.1";
const privateRoot = path.resolve(".local/wordpress-import");
const [directory, ...extra] = process.argv.slice(2);
const output = path.resolve(directory ?? ".");
assert(
  directory && !extra.length && path.dirname(output) === privateRoot && !fs.existsSync(output),
  "Supply a new direct child of .local/wordpress-import for report output.",
);
const pilotRoot = path.join(privateRoot, "stabilization-pilot-2026-11-19");
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const same = (a, b, message) => assert.equal(digest(a), digest(b), message);
function json(file) {
  const stat = fs.lstatSync(file);
  assert(stat.isFile() && stat.size <= 8 * 1024 * 1024, "Invalid private receipt size or type.");
  const bytes = fs.readFileSync(file);
  return { file, sha256: sha256(bytes), data: JSON.parse(bytes) };
}
const closeout = json(path.join(pilotRoot, "closeout.json"));
const handoff = json(path.join(pilotRoot, "handoff-record-2026-11-19.json"));
assert.equal(closeout.sha256, handoff.data.original_closeout.sha256);
assert.equal(closeout.data.claims.apply, false);
const originalSources = closeout.data.original_exports;
const boundEvidence = new Map(
  closeout.data.evidence.map((item) => [path.resolve(item.file), item.sha256]),
);
function accepted(relative) {
  const artifact = json(path.join(pilotRoot, relative));
  assert.equal(
    artifact.sha256,
    boundEvidence.get(artifact.file),
    `Changed accepted evidence: ${relative}`,
  );
  return artifact;
}
const planFile = accepted("plan-v3/plan.json");
const articleFile = accepted("verification-v1/article-contract.json");
const recommendationFile = accepted("verification-v1/recommendations.json");
const targetFile = accepted("target-before-v2.json");
const ledger = json(path.join(privateRoot, "content-review-2026-11-19.json"));
const plan = planFile.data,
  profile = plan.profile,
  limits = articleFile.data.limits;
same(plan.sources, originalSources, "Accepted export receipts differ.");
assert.equal(digest(targetFile.data), plan.target_snapshot_hash);
assert.equal(profile.language, "fa");
assert.equal(plan.writes + articleFile.data.writes + targetFile.data.writes, 0);
assert.equal(recommendationFile.data.source_plan.activation_eligible, false);
const pilotIds = new Set(profile.pilot_ids);
const titleReview = new Map(ledger.data.flagged.map(({ id, title }) => [id, title]));
assert.equal(titleReview.size, ledger.data.flagged.length);
same(
  [...pilotIds].sort(),
  ledger.data.curated.map(({ id }) => id).sort(),
  "Pilot/ledger identities differ.",
);

const sources = [];
function read(file, table, columns, visit, bare = false) {
  const exportInfo = readResult(file, { table, columns: columns.split(" "), bare }, visit);
  same(
    exportInfo,
    originalSources.find((source) => source.file === file),
    `Changed result export: ${file}`,
  );
  sources.push(exportInfo);
}
function append(map, key, row) {
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(row);
}
function insert(map, key, row) {
  assert(!map.has(key), "Duplicate source identity.");
  map.set(key, row);
}
const terms = new Map(),
  taxonomy = new Map(),
  metadata = new Map(),
  relationships = new Map(),
  options = new Map();
const metaIds = new Set(),
  linkIds = new Set();
read(
  "article-terms.sql",
  profile.source_prefix + "postmeta",
  "term_id name slug term_group term_taxonomy_id taxonomy description parent count",
  (row) => {
    assert(["category", "post_tag"].includes(row.taxonomy));
    insert(terms, row.term_id, row);
    insert(taxonomy, row.term_taxonomy_id, row);
  },
  true,
);
read("content-metadata.sql", "pm", "meta_id post_id meta_key meta_value", (row) => {
  assert(!metaIds.has(row.meta_id));
  metaIds.add(row.meta_id);
  append(metadata, row.post_id, row);
});
read("content-term-links.sql", "tr", "object_id term_taxonomy_id term_order", (row) => {
  const identity = `${row.object_id}:${row.term_taxonomy_id}`;
  assert(!linkIds.has(identity) && taxonomy.has(row.term_taxonomy_id));
  linkIds.add(identity);
  append(relationships, row.object_id, row);
});
read(
  "recommendation-options.sql",
  profile.source_prefix + "options",
  "option_id option_name option_value",
  (row) => {
    insert(options, row.option_name, row);
  },
);

const groups = groupsFromOptions([...options.values()], profile);
same(groups, plan.groups, "Option list membership differs from the accepted plan.");
const references = new Map();
const sourceRules = new Map(
  recommendationFile.data.source_plan.groups.map((row) => [row.source_group, row]),
);
for (const [group, ids] of Object.entries(groups)) {
  const rule = sourceRules.get(group);
  same(
    rule.source_article_ids,
    ids,
    "Option list differs from the accepted recommendation mapper.",
  );
  for (let index = 0; index < ids.length; index++) {
    const key = `options_${group}_${index}_article`;
    const pointer = options.get(key),
      binding = options.get(`_${key}`);
    assert(binding && ids.includes(Number(pointer.option_value)));
    append(references, Number(pointer.option_value), {
      group,
      source_option_key: key,
      option_id: pointer.option_id,
      field_binding_option_id: binding.option_id,
      source_article_id: Number(pointer.option_value),
      status: rule.status,
    });
  }
}
same(
  [...references.keys()].sort(),
  [...pilotIds].sort(),
  "Pilot does not cover the received option targets.",
);

function termAncestors(term) {
  const seen = new Set([term.term_id]);
  const ancestors = [];
  while (term.parent) {
    const parent = terms.get(term.parent);
    assert(
      term.taxonomy === "category" &&
        parent?.taxonomy === "category" &&
        !seen.has(parent.term_id) &&
        seen.size <= 30,
      "Unexpected source taxonomy ancestry.",
    );
    seen.add(parent.term_id);
    ancestors.push(parent.term_id);
    term = parent;
  }
  return ancestors;
}
const termRows = [...terms.values()].map((term) => {
  const kind = term.taxonomy === "post_tag" ? "tag" : "category";
  const targetSlug = slug(kind, term.term_id, term.slug);
  const ancestors = termAncestors(term);
  const description = htmlShape(
    convertBody(term.description, profile.source_origin).html,
  ).text.trim();
  return {
    id: term.term_id,
    taxonomy_id: term.term_taxonomy_id,
    kind,
    parent: term.parent,
    ancestors,
    slug: targetSlug,
    fallback: targetSlug !== term.slug,
    has_description: meaningful(description),
    over_text_bound: [...term.name].length > 200 || [...description].length > 1000,
  };
});
const termById = new Map(termRows.map((row) => [row.id, row]));
const prepared = new Map(articleFile.data.articles.map((row) => [row.source_id, row]));
const planned = new Map(
  plan.records.filter((row) => row.kind === "post").map((row) => [row.source_id, row]),
);
const planByKey = new Map(plan.plan.rows.map((row) => [row.key, row]));
assert.equal(prepared.size, pilotIds.size);
assert.equal(planned.size, pilotIds.size);

function comparePilot(post, rows, termsForPost, recommendationReferences) {
  const record = planned.get(post.ID),
    ordinary = prepared.get(post.ID),
    decision = planByKey.get(record.key);
  same(post, record.source_provenance.post, "Pilot source post differs from plan provenance.");
  same(
    rows,
    record.source_provenance.metadata,
    "Pilot selected metadata differs from plan provenance.",
  );
  same(record.source_hash, digest(record.source_provenance), "Pilot provenance hash differs.");
  assert.equal(record.source_modified_utc, sourceTime(post.post_modified_gmt));
  same(
    termsForPost.map((term) => term.target_key).sort(),
    record.draft.term_keys,
    "Pilot term links differ.",
  );
  same(
    recommendationReferences.map(({ group }) => group).sort(),
    record.recommendation_groups,
    "Pilot recommendation links differ.",
  );
  same(
    record.publication_holds,
    ordinary.publication_holds,
    "Pilot holds differ from ordinary preparation.",
  );
  assert.equal(decision.status, "new");
  assert.deepEqual(Object.keys(record.draft.translations), ["fa"]);
  const normalized = record.draft.translations.fa;
  assert.equal(post.post_title, normalized.title);
  assert.equal(post.post_title, ordinary.title);
  assert.equal(post.post_excerpt, "");
  assert.equal(normalized.summary ?? "", "");
  assert(Object.values(normalized.seo).every((value) => value === ""));
  assert(
    record.text_retained && ordinary.visible_text_retained && ordinary.stored_read_hash_preserved,
  );
  const stages = [post.post_content, normalized.body_html, ordinary.body_html].map((html) => {
    const { normalized_visible_text, ...metrics } = bodyMeasure(html);
    return {
      ...metrics,
      html_sha256: sha256(html),
      visible_text_sha256: sha256(normalized_visible_text),
    };
  });
  assert.equal(new Set(stages.map((stage) => stage.visible_text_sha256)).size, 1);
  assert.equal(stages[2].utf16, ordinary.utf16_units);
  assert.equal(stages[2].utf8, ordinary.utf8_bytes);
  return {
    source_id: post.ID,
    stable_key: record.key,
    title: { source: post.post_title, target_fa: ordinary.title },
    slug: { source: post.post_name, planned: record.draft.slug },
    source_clock: { published_gmt: post.post_date_gmt, modified_utc: record.source_modified_utc },
    source_post_provenance_sha256: record.source_hash,
    body: {
      source: stages[0],
      converted: stages[1],
      ordinary_prepared: stages[2],
      stored_read_hash_preserved: true,
    },
    summary: "",
    seo: normalized.seo,
    target_language: "fa",
    selected_metadata: rows.map(({ meta_id, meta_key }) => ({ meta_id, meta_key })),
    terms: termsForPost,
    recommendation_references: recommendationReferences,
    ordinary_content_hash_without_taxonomy: ordinary.content_hash,
    plan_decision: decision.status,
    draft_holds: record.draft_holds,
    publication_holds: record.publication_holds,
    deferred: record.deferred,
  };
}

const matrix = [],
  corpus = [];
const postIndex = new Map(),
  sourceSlugs = new Map();
const seoKeys = ["_yoast_wpseo_title", "_yoast_wpseo_metadesc", "_yoast_wpseo_canonical"];
const contentStops = [
  "empty_converted_text",
  "visible_text_loss",
  "body_over_current_limit",
  "body_control_byte",
  "title_outside_contract",
  "missing_modified_gmt",
  "taxonomy_over_writer_limit",
];
const patternReview = [
  "unsupported_markup",
  "inline_image",
  "bracket_token",
  "stripped_link_target",
  "fragment_or_placeholder_link",
  "enclosure",
  "elementor_data",
  "excerpt_present",
  "unwrapped_paragraph_breaks",
  "wordpress_block_comments",
  "explicit_seo",
  "term_text_over_bound",
];
const assessments = [
  "content_or_source_clock_hold",
  "language_review",
  "mapping_review_or_publication_hold",
  "simple_text_pattern_candidate",
];
read(
  "public-content.sql",
  "p",
  "ID post_type post_status post_author post_date post_date_gmt post_modified post_modified_gmt post_name post_title post_excerpt post_content post_parent menu_order guid",
  (post) => {
    const id = post.ID;
    assert(post.post_status === "publish" && ["post", "screenings"].includes(post.post_type));
    const isScreening = post.post_type === "screenings";
    const cohort = isScreening
      ? "screenings"
      : pilotIds.has(id)
        ? "pilot"
        : titleReview.has(id)
          ? "title_review"
          : "other_posts";
    if (titleReview.has(id))
      assert(
        cohort === "title_review" && titleReview.get(id) === post.post_title,
        "Historical title-review row differs from the received source.",
      );
    insert(postIndex, id, cohort);
    if (!isScreening) append(sourceSlugs, post.post_name, id);
    const meta = (metadata.get(id) ?? []).sort((a, b) => a.meta_id - b.meta_id);
    const links = (relationships.get(id) ?? []).map((row) => {
      const t = termById.get(taxonomy.get(row.term_taxonomy_id).term_id);
      return {
        ...row,
        source_term_id: t.id,
        source_parent_id: t.parent,
        kind: t.kind,
        target_key: entityKey(profile, t.kind, t.id),
        target_slug: t.slug,
      };
    });
    const optionReferences = references.get(id) ?? [];
    if (cohort === "pilot") matrix.push(comparePilot(post, meta, links, optionReferences));
    const flags = new Set();
    const targetSlug = slug("post", id, post.post_name);
    if (targetSlug !== post.post_name) flags.add("fallback_slug");
    if (meaningful(post.post_excerpt)) flags.add("excerpt_present");
    if (links.some((row) => row.kind === "category")) flags.add("has_category");
    if (links.some((row) => row.kind === "tag")) flags.add("has_tag");
    if (links.some((row) => row.source_parent_id !== 0)) flags.add("has_child_category");
    if (links.some((row) => row.term_order !== 0)) flags.add("has_nonzero_term_order");
    if (links.some((row) => termById.get(row.source_term_id).over_text_bound))
      flags.add("term_text_over_bound");
    if (links.length === 0) flags.add("no_terms");
    if (links.length > 30) flags.add("taxonomy_over_writer_limit");
    if (meta.length === 0) flags.add("no_selected_metadata");
    const groupedMeta = new Map();
    for (const row of meta) append(groupedMeta, row.meta_key, row.meta_value);
    if ([...groupedMeta.values()].some((values) => values.length > 1))
      flags.add("repeated_metadata_key");
    const nonemptyMeta = (key) =>
      (groupedMeta.get(key) ?? []).some((value) => meaningful(value ?? ""));
    for (const [key, flag] of [
      ["_elementor_data", "elementor_data"],
      ["_thumbnail_id", "thumbnail_metadata"],
      ["_wp_old_date", "old_date_metadata"],
      ["_wp_old_slug", "old_slug_metadata"],
      ["enclosure", "enclosure"],
    ])
      if (nonemptyMeta(key)) flags.add(flag);
    if (seoKeys.some(nonemptyMeta)) flags.add("explicit_seo");
    if (nonemptyMeta("_yoast_wpseo_primary_category")) {
      flags.add("primary_category_hint");
      if (
        groupedMeta
          .get("_yoast_wpseo_primary_category")
          .some(
            (value) =>
              !links.some((row) => row.kind === "category" && row.source_term_id === Number(value)),
          )
      )
        flags.add("primary_category_hint_unlinked");
    }
    assert(!isScreening || optionReferences.length === 0);
    if (optionReferences.length) flags.add("shared_option_reference");
    const body = isScreening
      ? {
          flags: meaningful(post.post_content) ? new Set() : new Set(["empty_source_body"]),
          raw_utf16: post.post_content.length,
          converted_utf16: null,
          converted_utf8: null,
          shortcode_names: [],
        }
      : scanBody(post, profile, limits);
    for (const flag of body.flags) flags.add(flag);
    const assessment = isScreening
      ? null
      : contentStops.some((flag) => flags.has(flag))
        ? assessments[0]
        : !flags.has("arabic_script_in_both")
          ? assessments[1]
          : patternReview.some((flag) => flags.has(flag))
            ? assessments[2]
            : assessments[3];
    const builder =
      flags.has("empty_source_body") && flags.has("elementor_data")
        ? groupedMeta.get("_elementor_data").map(builderWidgets)
        : [];
    corpus.push({
      id,
      cohort,
      source_slug: post.post_name,
      normalized_slug: isScreening ? null : targetSlug,
      flags: [...flags].sort(),
      assessment,
      metadata_rows: meta.length,
      metadata_keys: [...groupedMeta.keys()].sort(),
      term_ids: links.map((row) => row.source_term_id),
      shortcode_names: body.shortcode_names,
      raw_utf16: body.raw_utf16,
      converted_utf16: body.converted_utf16,
      converted_utf8: body.converted_utf8,
      empty_body_builder_widgets: builder,
    });
  },
);
assert.equal(matrix.length, pilotIds.size);
assert.equal(corpus.filter(({ cohort }) => cohort === "title_review").length, titleReview.size);
assert(
  [...metadata.keys(), ...relationships.keys()].every((id) => postIndex.has(id)),
  "Missing metadata or term-link owner.",
);
const matrixTerms = plan.records
  .filter((row) => row.kind !== "post")
  .map((row) => {
    const actual = terms.get(row.source_id);
    same(actual, row.source_provenance, "Pilot term provenance differs.");
    assert.equal(row.draft.labels.fa, actual.name);
    assert.equal(row.draft.slug, termById.get(row.source_id).slug);
    assert.equal(
      row.draft.parent_key,
      actual.parent ? entityKey(profile, "category", actual.parent) : null,
    );
    assert.equal(row.draft.descriptions.fa, htmlShape(actual.description).text.trim());
    return {
      source_term_id: row.source_id,
      source_taxonomy_id: actual.term_taxonomy_id,
      stable_key: row.key,
      target_draft: row.draft,
    };
  });

const toScreeningLink = new Map([
  ["descripton_link", "insert_descripton_type"],
  ["danger_link", "insert_danger_type"],
  ["frequency_link", "insert_frequency_type"],
  ["video_link", null],
]);
const screeningFields = new Map();
const screeningLinks = [];
for (const { id } of corpus.filter(({ cohort }) => cohort === "screenings")) {
  const meta = new Map(
    (metadata.get(id) ?? []).map(({ meta_key, meta_value }) => [meta_key, meta_value]),
  );
  for (const [key, selector] of toScreeningLink) {
    const shape = screeningFields.get(key) ?? {
      link_mode: 0,
      content_mode: 0,
      populated: 0,
      active_link_targets: 0,
    };
    const mode = selector ? meta.get(selector) : null;
    if (mode === "link") shape.link_mode++;
    if (mode === "content") shape.content_mode++;
    screeningFields.set(key, shape);
    const value = meta.get(key)?.trim();
    if (!value) continue;
    const url = URL.parse(value, profile.source_origin);
    const sameSiteSlug =
      url?.origin === profile.source_origin && /^\/[^/]+\/?$/.test(url.pathname) && !url.search;
    const candidates = sameSiteSlug
      ? (sourceSlugs.get(url.pathname.replace(/^\/|\/$/g, "")) ?? [])
      : [];
    const active = selector === null || mode === "link";
    shape.populated++;
    if (active) shape.active_link_targets++;
    screeningLinks.push({
      screening_id: id,
      key,
      mode,
      active,
      source_post_slug_matches: candidates,
    });
  }
}

function distribution(rows, values) {
  const counted = new Map();
  for (const row of rows) {
    for (const value of values(row)) {
      if (!counted.has(value)) counted.set(value, { count: 0, sample_ids: [] });
      const found = counted.get(value);
      found.count++;
      if (found.sample_ids.length < 3) found.sample_ids.push(row.id);
    }
  }
  return Object.fromEntries([...counted].sort(([a], [b]) => a.localeCompare(b)));
}

const cohorts = {};
for (const name of ["pilot", "title_review", "other_posts", "screenings"]) {
  const rows = corpus.filter((row) => row.cohort === name);
  cohorts[name] = {
    count: rows.length,
    flag_counts: distribution(rows, (row) => row.flags),
    assessments: distribution(rows, (row) => (row.assessment ? [row.assessment] : [])),
    metadata_keys: distribution(rows, (row) => row.metadata_keys),
    shortcode_names: distribution(rows, (row) => row.shortcode_names),
    metadata_rows: rows.reduce((total, row) => total + row.metadata_rows, 0),
    term_links: rows.reduce((total, row) => total + row.term_ids.length, 0),
    distinct_direct_term_ids: [...new Set(rows.flatMap((row) => row.term_ids))].sort(
      (a, b) => a - b,
    ),
    max_terms_per_row: Math.max(...rows.map((row) => row.term_ids.length)),
    max_raw_utf16: Math.max(...rows.map((row) => row.raw_utf16)),
    max_converted_utf16:
      name === "screenings" ? null : Math.max(...rows.map((row) => row.converted_utf16)),
    max_converted_utf8:
      name === "screenings" ? null : Math.max(...rows.map((row) => row.converted_utf8)),
  };
  if (name !== "screenings")
    assert.equal(
      Object.values(cohorts[name].assessments).reduce((n, row) => n + row.count, 0),
      rows.length,
    );
}
const proposedSlugs = new Map();
for (const row of corpus.filter(({ normalized_slug }) => normalized_slug !== null))
  append(proposedSlugs, `post:${row.normalized_slug}`, row.id);
for (const term of termRows) append(proposedSlugs, `${term.kind}:${term.slug}`, term.id);
const slugConflicts = {
  within_source: [...proposedSlugs].filter(([, ids]) => ids.length > 1),
  against_accepted_snapshot: targetFile.data.entities.flatMap(({ kind, slug: existing }) =>
    proposedSlugs.has(`${kind}:${existing}`)
      ? [[`${kind}:${existing}`, proposedSlugs.get(`${kind}:${existing}`)]]
      : [],
  ),
};
for (const { file, bytes, sha256: hash } of sources)
  same(
    resultFingerprint(file),
    { file, bytes, sha256: hash },
    `Export changed during review: ${file}`,
  );
const privateInput = (item) => ({
  file: path.relative(process.cwd(), item.file).split(path.sep).join("/"),
  sha256: item.sha256,
});
const provenance = {
  review_version: reviewVersion,
  accepted_profile_hash: plan.profile_hash,
  accepted_converter: plan.converter_version,
  sources,
  evidence: [closeout, handoff, planFile, articleFile, recommendationFile, targetFile, ledger].map(
    privateInput,
  ),
};
fs.mkdirSync(output, { mode: 0o700 });
function write(name, data) {
  fs.writeFileSync(path.join(output, name), JSON.stringify(data, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
}
write("pilot-comparison.json", { ...provenance, writes: 0, articles: matrix, terms: matrixTerms });
write("corpus-patterns.json", {
  ...provenance,
  writes: 0,
  cohorts,
  screening_fields: Object.fromEntries(screeningFields),
  screening_links: screeningLinks,
  terms: termRows,
  slug_conflicts: slugConflicts,
  body_limits: limits,
  assessment_order: assessments,
  content_stops: contentStops,
  pattern_review: patternReview,
});
write("corpus-rows.json", { review_version: reviewVersion, rows: corpus });
console.log(
  JSON.stringify({
    output,
    counts: Object.fromEntries(Object.entries(cohorts).map(([name, { count }]) => [name, count])),
    compared_articles: matrix.length,
    compared_terms: matrixTerms.length,
    writes: 0,
  }),
);
