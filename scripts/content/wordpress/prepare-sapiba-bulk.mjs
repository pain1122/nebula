import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { normalizeArticleBody } from "./article-body-mapping.mjs";
import { htmlShape, meaningful } from "./corpus-shapes.mjs";
import {
    convertBody,
    digest,
    entityKey,
    groupsFromOptions,
    sourceTime,
} from "./pilot.mjs";
import { readResult } from "./result-reader.mjs";

const root = path.resolve(".local/wordpress-import");
const [directory, actorOverride, ...extra] = process.argv.slice(2);
const destination = path.resolve(directory ?? ".");
assert(
    directory &&
        !extra.length &&
        path.dirname(destination) === root &&
        !fs.existsSync(destination),
    "Supply a new direct child of .local/wordpress-import and optionally an admin public ULID.",
);
const sha = (value) => createHash("sha256").update(value).digest("hex");
const load = (file, expected) => {
    const location = path.join(root, file);
    assert(fs.lstatSync(location).isFile());
    const bytes = fs.readFileSync(location);
    if (expected)
        assert.equal(sha(bytes), expected, `Changed evidence: ${file}`);
    return JSON.parse(bytes);
};
const closed = load(
    "stabilization-pilot-2026-11-19/closeout.json",
    "c3cf24b98f767c392723d6103440ad11955ac317b3f77feb2b65d352790d185e",
);
const planFile = closed.evidence.find(({ file }) =>
    file.endsWith("plan-v3/plan.json"),
);
const { profile } = load(
    "stabilization-pilot-2026-11-19/plan-v3/plan.json",
    planFile.sha256,
);
const ledger = load(
    "comparison-corpus-2026-11-19/corpus-rows.json",
    "3695d9aab59dc7eb6707cc69e31b808ba23748f572af3fe090c50cb5bb1e76d7",
);
const samples = load(
    "body-mapping-samples-2026-11-19/verification.json",
    "ef5797c1585625a74d82ae1a5efe4dcbf779d97f0ba92dc832d7ce6b7224e275",
);
const pilot = load(
    "sapiba-live-1795186773292/pilot-import-verified.json",
    "5677dcd70e2df4b69c62ece1d23c01b3f1c982ec32615ea28cba4ef4bd69f902",
);
const actor =
    actorOverride ??
    load("sapiba-live-1795186773292/package.json").approved_actor_public_id;
assert(/^[0-7][0-9a-hjkmnp-tv-z]{25}$/.test(actor));
const stable = load(
    "sapiba-served-preview-1795195502606/acceptance.json",
    "c9c970f96e5f96a39395ca11381876709c89ec6dc7720ee79c3578ff0b04ede4",
);

const eligible = new Map(
    ledger.rows
        .filter(
            (row) =>
                row.cohort === "other_posts" &&
                (row.flags.includes("arabic_script_in_both") ||
                    row.id === 22748),
        )
        .map((row) => [row.id, row]),
);
assert.equal(eligible.size, 785);
const review = ledger.rows
    .filter(
        (row) =>
            ["title_review", "other_posts"].includes(row.cohort) &&
            !eligible.has(row.id),
    )
    .map((row) => ({
        source_id: row.id,
        slug: row.source_slug,
        reason:
            row.cohort === "title_review"
                ? "title_review"
                : "language_and_editorial_review",
    }));
assert.equal(review.length, 3517);

const sources = [];
function read(file, table, columns, visit, bare = false) {
    const observed = readResult(
        file,
        { table, columns: columns.split(" "), bare },
        visit,
    );
    assert.deepEqual(
        observed,
        closed.original_exports.find((item) => item.file === file),
    );
    sources.push(observed);
}
const posts = new Map(),
    metadata = new Map(),
    terms = new Map(),
    termTaxonomy = new Map();
const relationships = new Map(),
    options = [];
const append = (map, key, value) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(value);
};
read(
    "public-content.sql",
    "p",
    "ID post_type post_status post_author post_date post_date_gmt post_modified post_modified_gmt post_name post_title post_excerpt post_content post_parent menu_order guid",
    (row) => {
        if (eligible.has(row.ID)) posts.set(row.ID, row);
    },
);
read(
    "content-metadata.sql",
    "pm",
    "meta_id post_id meta_key meta_value",
    (row) => {
        if (eligible.has(row.post_id)) append(metadata, row.post_id, row);
    },
);
read(
    "article-terms.sql",
    profile.source_prefix + "postmeta",
    "term_id name slug term_group term_taxonomy_id taxonomy description parent count",
    (row) => {
        terms.set(row.term_id, row);
        termTaxonomy.set(row.term_taxonomy_id, row.term_id);
    },
    true,
);
read(
    "content-term-links.sql",
    "tr",
    "object_id term_taxonomy_id term_order",
    (row) => {
        if (eligible.has(row.object_id))
            append(
                relationships,
                row.object_id,
                termTaxonomy.get(row.term_taxonomy_id),
            );
    },
);
read(
    "recommendation-options.sql",
    profile.source_prefix + "options",
    "option_id option_name option_value",
    (row) => options.push(row),
);
const sharedIds = new Set(
    Object.values(groupsFromOptions(options, profile)).flat(),
);
assert.deepEqual(
    [...sharedIds].sort((a, b) => a - b),
    [...profile.pilot_ids].sort((a, b) => a - b),
);
assert.equal(posts.size, eligible.size);

const baselineBytes = execFileSync(
    "docker",
    [
        "exec",
        "--user",
        "33:33",
        "--workdir",
        "/var/www",
        "checkupino_app",
        "php",
        "scripts/content/wordpress/snapshot-catalog.php",
    ],
    { timeout: 20000, maxBuffer: 2 * 1024 * 1024, windowsHide: true },
);
const baseline = JSON.parse(baselineBytes);
assert.equal(baseline.writes, 0);
assert.equal(baseline.catalog_revision, stable.catalog.revision);
assert.equal(baseline.entities_hash, stable.catalog.entities_hash);
assert.equal(baseline.jobs_hash, stable.catalog.queue_hash);

const slugPattern = /^[a-z0-9][a-z0-9-]{1,158}[a-z0-9]$/;
const slug = (value, kind, id) =>
    slugPattern.test(value) ? value : `wp-${kind}-${id}`;
const localized = (title, summary, body_html) => ({
    title,
    summary,
    body_html,
    seo: {
        title: "",
        description: "",
        keywords: "",
        schema_json: "",
        canonical_url: "",
    },
});
const item = (kind, id, clock, source, draft, holds) => ({
    source_key: entityKey(profile, kind, id),
    kind,
    source_id: id,
    source_modified_utc: clock,
    source_hash: digest(source),
    transform_hash: digest({ draft, holds }),
    publication_holds: holds,
    draft,
});
const known = new Map(
    pilot.native_results
        .filter((row) => row.kind === "category")
        .map((row) => [row.source_id, row]),
);
const pinned = new Map(),
    categories = new Map();
function includeCategory(id) {
    const key = entityKey(profile, "category", id);
    if (pinned.has(key) || categories.has(key)) return key;
    const term = terms.get(id);
    assert(term?.taxonomy === "category" && term.parent !== id);
    // The accepted source inventory has at most one level of ancestry.
    assert(!term.parent || terms.get(term.parent)?.parent === 0);
    const parent = term.parent ? includeCategory(term.parent) : null;
    const description = htmlShape(
        convertBody(term.description, profile.source_origin).html,
    ).text.trim();
    assert(
        meaningful(term.name) &&
            [...term.name].length <= 200 &&
            [...description].length <= 1000,
    );
    const termSlug = slug(term.slug, "category", id);
    const occupied = baseline.entities.find(
        (row) => row.kind === "category" && row.slug === termSlug,
    );
    if (known.has(id)) {
        const old = known.get(id);
        assert(
            occupied?.target_id === old.target.public_id &&
                occupied.revision === old.target.version &&
                !occupied.archived,
        );
        assert(
            old.labels.fa === term.name &&
                (old.descriptions.fa ?? "") === description,
        );
        pinned.set(key, old.target);
    } else {
        assert(!occupied, `Category slug collision on ${id}`);
        categories.set(
            key,
            item(
                "category",
                id,
                null,
                term,
                {
                    kind: "category",
                    slug: termSlug,
                    labels: { fa: term.name },
                    descriptions: { fa: description },
                    parent_key: parent,
                },
                [],
            ),
        );
    }
    return key;
}

const articles = [],
    verified = [];
for (const [id, post] of [...posts].sort(([a], [b]) => a - b)) {
    const row = eligible.get(id);
    assert(
        post.post_type === "post" &&
            post.post_status === "publish" &&
            !sharedIds.has(id),
    );
    const termIds = relationships.get(id)?.sort((a, b) => a - b);
    assert.deepEqual(
        termIds,
        [...row.term_ids].sort((a, b) => a - b),
    );
    const postSlug = slug(post.post_name, "post", id);
    assert.equal(postSlug, row.normalized_slug);
    assert(
        !baseline.entities.some(
            (entity) => entity.kind === "post" && entity.slug === postSlug,
        ),
    );
    const meta = (metadata.get(id) ?? []).sort((a, b) => a.meta_id - b.meta_id);
    assert.deepEqual(
        [...new Set(meta.map(({ meta_key }) => meta_key))].sort(),
        [...row.metadata_keys].sort(),
    );
    const sample = samples.articles.find((entry) => entry.source_id === id);
    const ordinary = samples.ordinary_preparation.find(
        (entry) => entry.source_id === id,
    );
    const mapped =
        sample ??
        normalizeArticleBody(post.post_content, profile.source_origin);
    const body = ordinary?.body_html ?? mapped.html;
    const clock = sourceTime(post.post_modified_gmt);
    const visible = htmlShape(body).text;
    const usable =
        clock &&
        (sample
            ? sha(post.post_content) === sample.sql_body_sha256 &&
              ordinary?.stored_read_hash_preserved
            : mapped.text_retained) &&
        /\p{Script=Arabic}/u.test(post.post_title) &&
        /\p{Script=Arabic}/u.test(visible) &&
        meaningful(visible) &&
        [...post.post_title].length <= 200 &&
        body.length <= 500000 &&
        Buffer.byteLength(body) <= 2000000 &&
        [...post.post_excerpt].length <= 1000;
    if (!usable) {
        review.push({
            source_id: id,
            slug: postSlug,
            reason: "body_or_source_clock_review",
        });
        continue;
    }
    assert(
        !meta.some(
            ({ meta_key, meta_value }) =>
                /^_yoast_wpseo_(title|metadesc|canonical)$/.test(meta_key) &&
                meta_value.trim(),
        ),
        `Explicit SEO metadata needs mapping for ${id}`,
    );
    const holds = new Set([
        ...mapped.publication_holds,
        "elementor_layout_review",
    ]);
    if (meta.some(({ meta_key }) => meta_key === "enclosure"))
        holds.add("legacy_enclosure_review");
    const draft = {
        slug: postSlug,
        translations: {
            fa: localized(post.post_title, post.post_excerpt, body),
        },
        health_references: [],
        source_links: [],
        term_keys: termIds.map(includeCategory),
        intent: "draft",
    };
    articles.push(
        item(
            "post",
            id,
            clock,
            { post, meta, termIds },
            draft,
            [...holds].sort(),
        ),
    );
    verified.push({
        source_id: id,
        slug: postSlug,
        term_ids: termIds,
        source_modified_utc: clock,
        body_sha256: sha(body),
        body_units: body.length,
        publication_holds: [...holds].sort(),
        metadata: meta.map(({ meta_id, meta_key, meta_value }) => ({
            meta_id,
            meta_key,
            sha256: sha(meta_value),
        })),
    });
}
assert(
    articles.length &&
        articles.length +
            baseline.entities.filter(({ kind }) => kind === "post").length <=
            1000,
);
const items = [...categories.values(), ...articles];
assert.equal(
    new Set(items.map(({ kind, draft }) => `${kind}:${draft.slug}`)).size,
    items.length,
);
const profileHash = digest({
    source_profile: profile,
    mapping: "sapiba-bulk-fa-2026-11-20.1",
    samples: samples.mapping_version,
});
const manifest = {
    schema_version: 2,
    actor_public_id: actor,
    source_instance: profile.source_instance,
    export_set_hash: digest(sources),
    profile_hash: profileHash,
    plan_hash: digest({ items, review }),
    initial_target_snapshot_hash: sha(baselineBytes),
    initial_catalog_revision: baseline.catalog_revision,
    initial_entities_hash: baseline.entities_hash,
    pinned_terms: Object.fromEntries(pinned),
    items,
};
const packageBytes = Buffer.from(JSON.stringify(manifest) + "\n");
assert(packageBytes.length <= 32 * 1024 * 1024);
fs.mkdirSync(destination, { mode: 0o700 });
const write = (name, bytes) =>
    fs.writeFileSync(path.join(destination, name), bytes, {
        flag: "wx",
        mode: 0o600,
    });
write("bulk.json", packageBytes);
write("catalog-before.json", baselineBytes);
write(
    "review.json",
    JSON.stringify(
        {
            sources,
            verified,
            held: review,
            screenings_deferred: ledger.rows.filter(
                ({ cohort }) => cohort === "screenings",
            ).length,
            recommendations_created: 0,
            writes: 0,
        },
        null,
        2,
    ) + "\n",
);
console.log(
    JSON.stringify({
        package: path.relative(
            process.cwd(),
            path.join(destination, "bulk.json"),
        ),
        sha256: sha(packageBytes),
        articles: articles.length,
        new_categories: categories.size,
        reused_categories: pinned.size,
        review: review.length,
        database_writes: 0,
    }),
);
