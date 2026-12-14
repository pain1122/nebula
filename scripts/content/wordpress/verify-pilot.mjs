import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { normalizePilot, planSync, digest } from "./pilot.mjs";
import { resultFingerprint } from "./result-reader.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const [snapshotFile, planDirectory, evidenceDirectory] = process.argv.slice(2);
if (!snapshotFile || !planDirectory || !evidenceDirectory)
    throw Error(
        "Usage: node verify-pilot.mjs target-snapshot.json plan-directory new-private-evidence-directory",
    );
const output = path.resolve(evidenceDirectory),
    privateRoot = path.resolve(".local/wordpress-import");
if (!output.startsWith(privateRoot + path.sep) || fs.existsSync(output))
    throw Error("Evidence must use a new private directory.");
function json(file) {
    if (
        !fs.lstatSync(file).isFile() ||
        fs.statSync(file).size > 16 * 1024 * 1024
    )
        throw Error("Invalid JSON input bound.");
    return JSON.parse(fs.readFileSync(file, "utf8"));
}
const source = json(path.join(planDirectory, "plan.json")),
    target = json(snapshotFile);
assert.equal(source.scope, "eleven_article_stabilization_dry_run_no_apply");
assert.equal(source.writes, 0);
assert.equal(target.scope, "read_only_stabilization_catalog");
assert.equal(target.writes, 0);
assert.equal(source.target_snapshot_hash, digest(target));
assert.deepEqual(source.profile, json(path.join(here, "pilot-profile.json")));
for (const receipt of source.sources) {
    const now = resultFingerprint(receipt.file);
    assert.equal(now.sha256, receipt.sha256);
    assert.equal(now.bytes, receipt.bytes);
}
assert.deepEqual(planSync(source.records, target.entities), source.plan);
assert.equal(source.counts.selected_posts, 11);
assert.equal(source.records.length, 15);

// Reconstruct content-only test inputs from preserved provenance; no source/target file is mutated.
const terms = source.records
    .filter((r) => r.kind !== "post")
    .map((r) => r.source_provenance);
const posts = source.records.filter((r) => r.kind === "post");
const input = {
    profile: source.profile,
    posts: posts.map((r) => r.source_provenance.post),
    metadata: posts.flatMap((r) => r.source_provenance.metadata),
    terms,
    relationships: posts.flatMap((r) =>
        r.draft.term_keys.map((key) => ({
            object_id: r.source_id,
            term_taxonomy_id: source.records.find((t) => t.key === key)
                .source_provenance.term_taxonomy_id,
        })),
    ),
    options: Object.entries(source.groups).flatMap(([group, ids]) => [
        { option_name: "options_" + group, option_value: String(ids.length) },
        ...ids.map((id, i) => ({
            option_name: `options_${group}_${i}_article`,
            option_value: String(id),
        })),
    ]),
};
assert.deepEqual(normalizePilot(input).records, source.records);
const simulated = source.records.map((r, i) => ({
    kind: r.kind,
    target_id: "01j" + String(i + 1).padStart(23, "0"),
    slug: r.draft.slug,
    revision: 1,
    content_hash: digest(["simulated_target_only", r.transform_hash]),
    archived: false,
    ...(r.kind === "post" ? { published_version: 1 } : {}),
}));
const bindings = source.records.map((r, i) => ({
    key: r.key,
    target_id: simulated[i].target_id,
    target_revision: 1,
    target_hash: simulated[i].content_hash,
    source_hash: r.source_hash,
    transform_hash: r.transform_hash,
    target_fingerprint: digest(simulated[i]),
    profile_hash: r.profile_hash,
    source_modified_utc: r.source_modified_utc,
}));
const cases = [];
function check(name, records, catalog = simulated, links = bindings, expect) {
    const plan = planSync(records, catalog, links);
    expect(plan);
    assert.equal(plan.writes, 0);
    assert.equal(plan.deletions, 0);
    assert(
        plan.rows.every(
            (r) => !r.apply_authorized && !r.automatic_rule_retargeting,
        ),
    );
    cases.push({
        name,
        counts: plan.counts,
        missing_source_bindings: plan.missing_source_bindings.length,
    });
    return plan;
}
check("exact_repeat", source.records, simulated, bindings, (p) =>
    assert.equal(p.counts.unchanged, 15),
);
check(
    "partial_commit_resume_simulation",
    source.records,
    simulated.slice(0, 5),
    bindings.slice(0, 5),
    (p) => {
        assert.equal(p.counts.unchanged, 5);
        assert.equal(p.counts.new, 10);
    },
);
const changed = structuredClone(input);
changed.posts[0].post_content += "<p>Stabilization software fixture only.</p>";
changed.posts[0].post_modified_gmt = new Date(
    new Date(
        source.records.find((r) => r.kind === "post").source_modified_utc,
    ).getTime() + 1000,
)
    .toISOString()
    .slice(0, 19)
    .replace("T", " ");
check(
    "newer_source_to_draft",
    normalizePilot(changed).records,
    simulated,
    bindings,
    (p) => {
        assert.equal(p.counts.update, 1);
        assert.equal(p.counts.unchanged, 14);
        const row = p.rows.find((r) => r.status === "update");
        assert.equal(row.intent, "draft");
        assert.equal(row.published_version_preserved, 1);
        assert(row.recommendation_review_required);
    },
);
const articleIndex = source.records.findIndex((r) => r.kind === "post"),
    locallyChanged = structuredClone(simulated);
locallyChanged[articleIndex].content_hash = digest("simulated_local_edit");
check("local_edit_conflict", source.records, locallyChanged, bindings, (p) => {
    assert.equal(p.counts.conflict, 1);
    assert.equal(p.counts.unchanged, 14);
});
for (const [name, seconds] of [
    ["equal_source_clock", 0],
    ["older_source_clock", -1],
]) {
    const older = structuredClone(changed);
    older.posts[0].post_modified_gmt = new Date(
        new Date(source.records[articleIndex].source_modified_utc).getTime() +
            seconds * 1000,
    )
        .toISOString()
        .slice(0, 19)
        .replace("T", " ");
    check(name, normalizePilot(older).records, simulated, bindings, (p) => {
        assert.equal(p.counts.held, 1);
        assert.equal(p.counts.unchanged, 14);
    });
}
const changedTerms = structuredClone(input);
changedTerms.terms[0].name += " software fixture";
check(
    "taxonomy_change_requires_review",
    normalizePilot(changedTerms).records,
    simulated,
    bindings,
    (p) => {
        assert(p.counts.held > 1);
        assert.equal(p.counts.update, 0);
    },
);
const changedProfile = structuredClone(input);
changedProfile.profile.mapping_version += ".fixture";
check(
    "mapping_revision_hold",
    normalizePilot(changedProfile).records,
    simulated,
    bindings,
    (p) => assert.equal(p.counts.held, 15),
);
check(
    "missing_source_is_not_deletion",
    source.records.filter((_, i) => i !== articleIndex),
    simulated,
    bindings,
    (p) => {
        assert.equal(p.counts.unchanged, 14);
        assert.deepEqual(p.missing_source_bindings, [
            source.records[articleIndex].key,
        ]);
    },
);
const collided = [{ ...simulated[0], target_id: "01j" + "9".repeat(23) }];
check("unbound_category_collision", source.records, collided, [], (p) => {
    assert.equal(p.counts.conflict, 1);
    assert(p.counts.held > 0);
});
const incomplete = structuredClone(input);
incomplete.posts.pop();
assert.throws(() => normalizePilot(incomplete));
cases.push({ name: "incomplete_pilot_refused", refused: true });

fs.mkdirSync(output, { mode: 0o700 });
const write = (file, data) =>
    fs.writeFileSync(
        path.join(output, file),
        JSON.stringify(data, null, 2) + "\n",
        { flag: "wx", mode: 0o600 },
    );
write("sync-cases.json", {
    scope: "simulated_bindings_no_database_no_apply",
    cases,
    writes: 0,
    durable_checkpoint_proof: false,
});
const image =
    "sha256:18eb9257e28f6dc11d59abba7691fe37b1d334a2429ce2be3b5cfb7b1a09f746";
const args = [
    "run",
    "--rm",
    "--pull",
    "never",
    "--network",
    "none",
    "--read-only",
    "--init",
    "--user",
    "33:33",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges:true",
    "--memory",
    "512m",
    "--memory-swap",
    "512m",
    "--cpus",
    "1",
    "--pids-limit",
    "16",
    "--tmpfs",
    "/tmp:rw,noexec,nosuid,nodev,size=64m,mode=1777",
    "--workdir",
    "/tool",
];
for (const [host, container, readonly] of [
    ["app", "/tool/app", true],
    ["vendor", "/tool/vendor", true],
    [here, "/tool/scripts/content/wordpress", true],
    [path.join(planDirectory, "plan.json"), "/plan.json", true],
    [path.join(planDirectory, "preview-input.json"), "/input.json", true],
    [output, "/out", false],
])
    args.push(
        "--mount",
        `type=bind,source=${path.resolve(host)},target=${container}${readonly ? ",readonly" : ""}`,
    );
function php(file, more = []) {
    console.log(
        execFileSync(
            "docker",
            [
                ...args,
                "--entrypoint",
                "php",
                image,
                `/tool/scripts/content/wordpress/${file}`,
                ...more,
            ],
            { encoding: "utf8", timeout: 60000, maxBuffer: 2 * 1024 * 1024 },
        ).trim(),
    );
}
php("preview-rules-and-content.php", [
    "/input.json",
    "/out/recommendations.json",
]);
php("validate-pilot.php");
const contract = json(path.join(output, "article-contract.json"));
const files = [
    "pilot.mjs",
    "pilot-profile.json",
    "pilot.test.mjs",
    "result-reader.mjs",
    "prepare-pilot.mjs",
    "verify-pilot.mjs",
    "validate-pilot.php",
    "snapshot-catalog.php",
    "snapshot-catalog.mjs",
    "preview-rules-and-content.php",
].map((f) => path.join(here, f));
files.push(
    ...[
        "ArticleContent.php",
        "ArticleRichText.php",
        "ArticleBodyPolicy.php",
        "Import/WordPressArticleRecommendationMap.php",
        "Import/WordPressTextPreview.php",
    ].map((f) => path.resolve("app/Services/Content", f)),
);
write("verification.json", {
    scope: "eleven_article_stabilization_software_proof_no_apply",
    plan_hash: digest(source),
    actual_target_plan: source.plan.counts,
    simulated_sync_cases: cases.length,
    ordinary_articles: contract.articles.length,
    exact_recommendation_cases: contract.recommendation_cases,
    source_rule_statuses: contract.source_rule_statuses,
    source_files: files.map((file) => ({
        file: path.relative(process.cwd(), file).replaceAll("\\", "/"),
        sha256: crypto
            .createHash("sha256")
            .update(fs.readFileSync(file))
            .digest("hex"),
    })),
    writes: 0,
    live_apply: false,
    durable_checkpoint_proof: false,
    clinical_activation: false,
});
console.log(
    JSON.stringify({
        evidence: output,
        sync_cases: cases.length,
        ordinary_articles: contract.articles.length,
        exact_recommendation_cases: contract.recommendation_cases,
        writes: 0,
    }),
);
