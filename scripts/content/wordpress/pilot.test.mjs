import { test } from "node:test";
import assert from "node:assert/strict";
import { resultRows } from "./result-reader.mjs";
import {
    canonical,
    convertBody,
    digest,
    normalizePilot,
    planSync,
    sourceTime,
} from "./pilot.mjs";

test("literal result parsing preserves Unicode, escapes, NULL/zero and ignores non-executed DDL", () => {
    const input =
        "-- comment\nCREATE TABLE `p` (`id` int); /*! SET @x=1 */; INSERT INTO `p` (`id`,`text`) VALUES (1,'سلام\\nquoted\\'text'),(2,NULL),(0,'it''s'); COMMIT;";
    assert.deepEqual(
        [...resultRows(input, { table: "p", columns: ["id", "text"] })],
        [
            { id: 1, text: "سلام\nquoted'text" },
            { id: 2, text: null },
            { id: 0, text: "it's" },
        ],
    );
});
test("SQL-looking data is one literal and comments are not result rows", () => {
    const input =
        "/* INSERT INTO p (id) VALUES (90); */ INSERT INTO p (id,text) VALUES(1,'line\nINSERT INTO p (id) VALUES(99);');";
    assert.equal(
        [...resultRows(input, { table: "p", columns: ["id", "text"] })].length,
        1,
    );
});
for (const [label, sql, projection] of [
    [
        "expression",
        "INSERT INTO p (id) VALUES(SLEEP(1));",
        { table: "p", columns: ["id"] },
    ],
    [
        "wrong columns",
        "INSERT INTO p (other) VALUES(1);",
        { table: "p", columns: ["id"] },
    ],
    [
        "wrong table",
        "INSERT INTO users (id) VALUES(1);",
        { table: "p", columns: ["id"] },
    ],
    [
        "missing columns",
        "INSERT INTO p VALUES(1);",
        { table: "p", columns: ["id"] },
    ],
    [
        "truncation",
        "INSERT INTO p (id) VALUES(1",
        { table: "p", columns: ["id"] },
    ],
    ["unsupported DML", "DELETE FROM p;", { table: "p", columns: ["id"] }],
    [
        "unknown escape",
        "INSERT INTO p (id) VALUES('\\q');",
        { table: "p", columns: ["id"] },
    ],
    [
        "integer bound",
        "INSERT INTO p (id) VALUES(9007199254740993);",
        { table: "p", columns: ["id"] },
    ],
    [
        "quoted identifier whitespace",
        "INSERT INTO ` p` (id) VALUES(1);",
        { table: "p", columns: ["id"] },
    ],
])
    test("reader refuses " + label, () =>
        assert.throws(() => [...resultRows(sql, projection)]),
    );
test("known bare terms projection is explicit rather than inferred", () => {
    assert.deepEqual(
        [
            ...resultRows("INSERT INTO mislabeled VALUES(3,'category');", {
                table: "mislabeled",
                columns: ["id", "kind"],
                bare: true,
            }),
        ],
        [{ id: 3, kind: "category" }],
    );
});
test("canonical hashing ignores object order but preserves array/value types", () => {
    assert.equal(digest({ b: 1, a: "1" }), digest({ a: "1", b: 1 }));
    assert.notEqual(digest([1, "1"]), digest(["1", 1]));
    assert.throws(() => canonical(new Date()));
    assert.throws(() => canonical(Array(2)));
});
test("conversion is inert, retains visible text, and records media/shortcodes instead of admitting them", () => {
    const converted = convertBody(
        '<h1>عنوان</h1><p onclick="bad()">Text [dflip id="1"]</p><img src="https://media.invalid/image.png" alt="تصویر"><script>bad()</script><a href="javascript:bad()">Link</a>',
        "https://source.invalid",
    );
    assert(converted.text_retained);
    assert(!converted.html.includes("<img"));
    assert(!converted.html.includes("<script"));
    assert(!converted.html.includes("onclick"));
    assert(!converted.html.includes("javascript:"));
    assert(converted.html.includes("<h2>"));
    assert.equal(converted.images.length, 1);
    assert.equal(converted.shortcodes.length, 1);
});
test("source timestamps remain UTC and are not relabelled as Tehran", () => {
    assert.equal(sourceTime("2022-12-01 00:00:00"), "2022-12-01T00:00:00.000Z");
    assert.equal(sourceTime("0000-00-00 00:00:00"), null);
    assert.throws(() => sourceTime("2022-02-31 00:00:00"));
});

function fixture() {
    const profile = {
        schema_version: 1,
        mapping_version: "test-1",
        source_instance: "example-wordpress",
        source_origin: "https://source.invalid",
        publication_policy: "draft_only_no_apply",
        language: "fa",
        pilot_ids: Array.from({ length: 11 }, (_, i) => i + 1),
        rule_groups: ["diabetes", "alcohol"],
    };
    const posts = profile.pilot_ids.map((ID) => ({
        ID,
        post_type: "post",
        post_status: "publish",
        post_title: "مقاله " + ID,
        post_name: "article-" + ID,
        post_content: "<p>متن مقاله</p>",
        post_modified_gmt: "2026-01-02 12:00:00",
        post_author: 999,
    }));
    return {
        profile,
        posts,
        metadata: [],
        terms: [],
        relationships: [],
        options: [
            { option_name: "options_diabetes", option_value: "1" },
            { option_name: "options_diabetes_0_article", option_value: "1" },
            { option_name: "options_alcohol", option_value: "0" },
        ],
    };
}
function record(data = fixture()) {
    return normalizePilot(data).records.find(
        (r) => r.source_id === 1 && r.kind === "post",
    );
}
function bound(r = record()) {
    const target = {
        kind: "post",
        target_id: "01j00000000000000000000001",
        slug: r.draft.slug,
        revision: 1,
        content_hash: digest("target-v1"),
        archived: false,
        published_version: 1,
    };
    const binding = {
        key: r.key,
        target_id: target.target_id,
        target_revision: 1,
        target_hash: target.content_hash,
        target_fingerprint: digest(target),
        source_hash: r.source_hash,
        transform_hash: r.transform_hash,
        profile_hash: r.profile_hash,
        source_modified_utc: r.source_modified_utc,
    };
    return { target, binding };
}
test("source normalization is deterministic, preserves attribution only as provenance and never sets paid/published flags", () => {
    const data = fixture();
    const first = normalizePilot(data),
        second = normalizePilot(structuredClone(data));
    assert.deepEqual(first, second);
    assert.equal(first.records.length, 11);
    assert.equal(first.records[0].draft.intent, "draft");
    assert.equal(first.records[0].draft.author_user_id, undefined);
    assert.equal(first.records[0].source_provenance.post.post_author, 999);
});
test("complete repeater inputs distinguish an empty list from missing data", () => {
    const data = fixture();
    data.options.pop();
    assert.throws(() => normalizePilot(data));
});
test("missing or duplicate pilot posts and dangling term links fail closed", () => {
    let data = fixture();
    data.posts.pop();
    assert.throws(() => normalizePilot(data));
    data = fixture();
    data.posts.push(data.posts[0]);
    assert.throws(() => normalizePilot(data));
    data = fixture();
    data.relationships.push({ object_id: 1, term_taxonomy_id: 100 });
    assert.throws(() => normalizePilot(data));
});
test("category hierarchy cycles cannot become import order", () => {
    const data = fixture();
    data.terms = [
        {
            term_id: 1,
            term_taxonomy_id: 1,
            taxonomy: "category",
            name: "A",
            slug: "aaa",
            description: "",
            parent: 2,
        },
        {
            term_id: 2,
            term_taxonomy_id: 2,
            taxonomy: "category",
            name: "B",
            slug: "bbb",
            description: "",
            parent: 1,
        },
    ];
    data.relationships = [{ object_id: 1, term_taxonomy_id: 1 }];
    assert.throws(() => normalizePilot(data));
});
test("new identities create only a draft plan; slug coincidence never adopts local content", () => {
    const r = record(),
        { target } = bound(r);
    assert.equal(planSync([r], []).rows[0].status, "new");
    const collision = planSync([r], [target]).rows[0];
    assert.equal(collision.status, "conflict");
    assert.equal(collision.reason, "unbound_slug_collision");
});
test("exact repeat is a no-op even when a published version exists", () => {
    const r = record(),
        { target, binding } = bound(r),
        plan = planSync([r], [target], [binding]);
    assert.equal(plan.rows[0].status, "unchanged");
    assert.equal(plan.rows[0].published_version_preserved, 1);
    assert.equal(plan.writes, 0);
    assert.equal(plan.rows[0].automatic_rule_retargeting, false);
});
test("newer source content plans a new draft and renewed recommendation review, never publication", () => {
    const { target, binding } = bound();
    const data = fixture();
    data.posts[0].post_content += "<p>New text</p>";
    data.posts[0].post_modified_gmt = "2026-01-03 12:00:00";
    const row = planSync([record(data)], [target], [binding]).rows[0];
    assert.equal(row.status, "update");
    assert.equal(row.intent, "draft");
    assert.equal(row.published_version_preserved, 1);
    assert(row.recommendation_review_required);
    assert.equal(row.automatic_rule_retargeting, false);
});
for (const mutation of ["hash", "revision", "archive", "missing"])
    test(
        "target " + mutation + " produces conflict instead of overwrite",
        () => {
            const r = record(),
                { target, binding } = bound(r);
            if (mutation === "hash") target.content_hash = digest("local edit");
            if (mutation === "revision") target.revision++;
            if (mutation === "archive") target.archived = true;
            assert.equal(
                planSync([r], mutation === "missing" ? [] : [target], [binding])
                    .rows[0].status,
                "conflict",
            );
        },
    );
for (const date of ["2026-01-01 12:00:00", "2026-01-02 12:00:00"])
    test("changed source at older/equal clock is held: " + date, () => {
        const { target, binding } = bound(),
            data = fixture();
        data.posts[0].post_content += "<p>Changed</p>";
        data.posts[0].post_modified_gmt = date;
        assert.equal(
            planSync([record(data)], [target], [binding]).rows[0].reason,
            "stale_or_ambiguous_source_clock",
        );
    });
test("mapping changes require review and metadata-only source updates do not create new content versions", () => {
    const { target, binding } = bound();
    let data = fixture();
    data.profile.mapping_version = "test-2";
    assert.equal(
        planSync([record(data)], [target], [binding]).rows[0].reason,
        "mapping_profile_changed",
    );
    data = fixture();
    data.metadata.push({
        meta_id: 1,
        post_id: 1,
        meta_key: "_wp_old_date",
        meta_value: "old",
    });
    data.posts[0].post_modified_gmt = "2026-01-03 12:00:00";
    const row = planSync([record(data)], [target], [binding]).rows[0];
    assert.equal(row.status, "unchanged");
    assert(row.binding_refresh_needed);
});
test("modified plans and duplicate target ownership are refused", () => {
    const r = record(),
        { target, binding } = bound(r);
    const tampered = structuredClone(r);
    tampered.draft.slug = "changed-without-hash";
    assert.throws(() => planSync([tampered], []));
    assert.throws(() => planSync([r, r], []));
    assert.throws(() =>
        planSync(
            [r],
            [target],
            [binding, { ...binding, key: "another-source:post:1" }],
        ),
    );
});
test("missing source bindings are reported without delete/archive actions; repeat/resume remains deterministic", () => {
    const r = record(),
        { target, binding } = bound(r);
    const absent = planSync([], [target], [binding]);
    assert.equal(absent.deletions, 0);
    assert.deepEqual(absent.missing_source_bindings, [r.key]);
    assert.deepEqual(
        planSync([r], [target], [binding]),
        planSync([r], [target], [binding]),
    );
});

function withTerm() {
    const data = fixture();
    data.terms = [
        {
            term_id: 10,
            term_taxonomy_id: 20,
            taxonomy: "category",
            name: "Care",
            slug: "care",
            description: "",
            parent: 0,
        },
    ];
    data.relationships = [{ object_id: 1, term_taxonomy_id: 20 }];
    return data;
}

test("source taxonomy identity and labels affect article provenance without treating labels as diagnoses", () => {
    const original = record(withTerm()),
        data = withTerm();
    data.terms[0].name = "Updated care";
    const changed = record(data);
    assert.notEqual(original.source_hash, changed.source_hash);
    assert.notEqual(original.transform_hash, changed.transform_hash);
    assert.deepEqual(changed.draft.health_references, []);
    assert.equal(changed.draft.translations.en, undefined);
    assert.equal(changed.draft.translations.fa.seo.title, "");
});

test("a target category collision holds dependent articles instead of planning an unresolved relationship", () => {
    const records = normalizePilot(withTerm()).records,
        category = records.find((r) => r.kind === "category");
    const { target } = bound(category);
    target.kind = "category";
    const plan = planSync(records, [target]);
    assert.equal(
        plan.rows.find((r) => r.key === category.key).status,
        "conflict",
    );
    const article = plan.rows.find(
        (r) => r.kind === "post" && r.source_id === 1,
    );
    assert.equal(article.status, "held");
    assert.equal(article.reason, "taxonomy_dependency_unresolved");
    assert.equal(plan.counts.new, 10);
});

test("missing category records hold dependants and hierarchy failures propagate across levels", () => {
    const data = withTerm();
    data.terms[0].parent = 11;
    data.terms.push({
        ...data.terms[0],
        term_id: 11,
        term_taxonomy_id: 21,
        parent: 0,
        slug: "parent",
    });
    const records = normalizePilot(data).records;
    const plan = planSync(
        records.filter((r) => r.source_id !== 11 || r.kind === "post"),
        [],
    );
    assert.equal(plan.rows.find((r) => r.kind === "category").status, "held");
    assert.equal(
        plan.rows.find((r) => r.kind === "post" && r.source_id === 1).status,
        "held",
    );
});

test("terms without source clocks require review when their semantic content changes", () => {
    const data = withTerm(),
        original = normalizePilot(data).records.find(
            (r) => r.kind === "category",
        );
    const { target, binding } = bound(original);
    target.kind = "category";
    binding.target_fingerprint = digest(target);
    data.terms[0].name = "New name";
    const changed = normalizePilot(data).records.find(
        (r) => r.kind === "category",
    );
    assert.equal(
        planSync([changed], [target], [binding]).rows[0].reason,
        "source_clock_unavailable",
    );
});

test("duplicate source slugs and source renames into another local slug are explicit conflicts", () => {
    const data = fixture();
    data.posts[1].post_name = data.posts[0].post_name;
    assert.equal(planSync(normalizePilot(data).records, []).counts.conflict, 2);
    const original = record(),
        { target, binding } = bound(original),
        renamed = fixture();
    renamed.posts[0].post_name = "occupied";
    renamed.posts[0].post_modified_gmt = "2026-01-03 12:00:00";
    const other = {
        ...target,
        target_id: "01j00000000000000000000002",
        slug: "occupied",
    };
    assert.equal(
        planSync([record(renamed)], [target, other], [binding]).rows[0].reason,
        "changed_slug_collision",
    );
});

test("partial committed bindings resume as no-ops plus remaining new records without fabricating commit proof", () => {
    const records = normalizePilot(fixture()).records;
    const { target, binding } = bound(records[0]);
    const plan = planSync(records, [target], [binding]);
    assert.equal(plan.counts.unchanged, 1);
    assert.equal(plan.counts.new, 10);
    assert.equal(plan.writes, 0);
    assert(plan.rows.every((r) => !r.apply_authorized));
});

test("tag parents and unknown constructs remain refused or explicitly held", () => {
    const data = withTerm();
    data.terms[0].taxonomy = "post_tag";
    data.terms[0].parent = 10;
    assert.throws(() => normalizePilot(data));
    const body = convertBody(
        "<details><summary>Read</summary><p>Body</p></details>",
        "https://source.invalid",
    );
    assert(body.text_retained);
    assert.equal(body.unsupported.details, 1);
    assert.equal(body.unsupported.summary, 1);
});

for (const [key, value] of [
    ["slug", "renamed-locally"],
    ["published_version", 2],
    ["working_state", "reviewed"],
]) {
    test(
        "target lifecycle/metadata changes cannot hide behind an unchanged content version: " +
            key,
        () => {
            const r = record(),
                { target, binding } = bound(r);
            target[key] = value;
            assert.equal(
                planSync([r], [target], [binding]).rows[0].reason,
                "local_target_state_changed",
            );
        },
    );
}
