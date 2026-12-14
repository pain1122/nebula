import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readResult, resultFingerprint } from "./result-reader.mjs";
import {
    normalizePilot,
    planSync,
    CONVERTER_VERSION,
    digest,
} from "./pilot.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const [snapshotFile, outputDirectory] = process.argv.slice(2);
if (!snapshotFile || !outputDirectory)
    throw Error(
        "Usage: node prepare-pilot.mjs target-snapshot.json new-private-directory",
    );
const output = path.resolve(outputDirectory),
    privateRoot = path.resolve(".local/wordpress-import");
if (!output.startsWith(privateRoot + path.sep) || fs.existsSync(output))
    throw Error("Output must be a new private directory.");
if (fs.statSync(snapshotFile).size > 2 * 1024 * 1024)
    throw Error("Target snapshot exceeds bound.");
const target = JSON.parse(fs.readFileSync(snapshotFile, "utf8"));
if (target.scope !== "read_only_stabilization_catalog" || target.writes !== 0)
    throw Error("Expected read-only catalog snapshot.");
const profile = JSON.parse(
    fs.readFileSync(path.join(here, "pilot-profile.json"), "utf8"),
);
const pilotIds = new Set(profile.pilot_ids),
    posts = [],
    metadata = [],
    terms = [],
    relationships = [],
    options = [],
    sources = [];
const seenPosts = new Set();
const read = (file, table, columns, visit, bare = false) =>
    sources.push(readResult(file, { table, columns, bare }, visit));
read(
    "public-content.sql",
    "p",
    [
        "ID",
        "post_type",
        "post_status",
        "post_author",
        "post_date",
        "post_date_gmt",
        "post_modified",
        "post_modified_gmt",
        "post_name",
        "post_title",
        "post_excerpt",
        "post_content",
        "post_parent",
        "menu_order",
        "guid",
    ],
    (row) => {
        if (seenPosts.has(row.ID))
            throw Error("Duplicate source post in export.");
        seenPosts.add(row.ID);
        if (pilotIds.has(row.ID)) posts.push(row);
    },
);
read(
    "content-metadata.sql",
    "pm",
    ["meta_id", "post_id", "meta_key", "meta_value"],
    (row) => {
        if (pilotIds.has(row.post_id)) metadata.push(row);
    },
);
// Known supplied SELECT projection: its bare INSERT table label is incorrect, never executed.
read(
    "article-terms.sql",
    profile.source_prefix + "postmeta",
    [
        "term_id",
        "name",
        "slug",
        "term_group",
        "term_taxonomy_id",
        "taxonomy",
        "description",
        "parent",
        "count",
    ],
    (row) => terms.push(row),
    true,
);
read(
    "content-term-links.sql",
    "tr",
    ["object_id", "term_taxonomy_id", "term_order"],
    (row) => {
        if (pilotIds.has(row.object_id)) relationships.push(row);
    },
);
read(
    "recommendation-options.sql",
    profile.source_prefix + "options",
    ["option_id", "option_name", "option_value"],
    (row) => options.push(row),
);
const normalized = normalizePilot({
    profile,
    posts,
    metadata,
    terms,
    relationships,
    options,
});
const plan = planSync(normalized.records, target.entities, []);
const counts = {
    exported_post_rows: sources[0].rows,
    selected_posts: posts.length,
    outside_pilot_unchanged: sources[0].rows - posts.length,
    selected_metadata: metadata.length,
    terms: normalized.records.filter((r) => r.kind !== "post").length,
    records: normalized.records.length,
};
const eligibility = normalized.records
    .filter((r) => r.kind === "post")
    .map((r) => ({
        source_id: r.source_id,
        draft_holds: r.draft_holds,
        publication_holds: r.publication_holds,
        image_nodes: r.deferred.images.length,
        shortcodes: r.deferred.shortcodes.length,
    }));
// No target binding is fabricated. A separate fixture test simulates future committed bindings.
const run = {
    scope: "eleven_article_stabilization_dry_run_no_apply",
    converter_version: CONVERTER_VERSION,
    profile,
    profile_hash: normalized.profile_hash,
    sources,
    target_snapshot_hash: digest(target),
    current_import_bindings: "none_established_by_this_pilot",
    counts,
    eligibility,
    plan,
    writes: 0,
    records: normalized.records,
    groups: normalized.groups,
};
for (const source of sources) {
    const now = resultFingerprint(source.file);
    if (now.sha256 !== source.sha256 || now.bytes !== source.bytes)
        throw Error("Source changed during planning.");
}
fs.mkdirSync(output, { mode: 0o700 });
fs.writeFileSync(
    path.join(output, "plan.json"),
    JSON.stringify(run, null, 2) + "\n",
    { flag: "wx", mode: 0o600 },
);
fs.writeFileSync(
    path.join(output, "preview-input.json"),
    JSON.stringify(
        {
            purpose: "private_wordpress_rule_content_dry_run",
            groups: normalized.groups,
            articles: normalized.records
                .filter((r) => r.kind === "post")
                .map((r) => ({
                    id: r.source_id,
                    title: r.draft.translations[profile.language].title,
                    source_slug: r.source_provenance.post.post_name,
                    html: r.draft.translations[profile.language].body_html,
                    text_retained: r.text_retained,
                    unresolved_shortcodes: r.deferred.shortcodes,
                })),
        },
        null,
        2,
    ),
    { flag: "wx", mode: 0o600 },
);
console.log(
    JSON.stringify({
        output,
        counts,
        decisions: plan.counts,
        draft_holds: eligibility.filter((r) => r.draft_holds.length).length,
        publication_holds: eligibility.filter((r) => r.publication_holds.length)
            .length,
        writes: 0,
    }),
);
