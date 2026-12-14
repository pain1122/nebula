import crypto from "node:crypto";
import { parseFragment } from "../../../frontend/node_modules/parse5/dist/index.js";

export const CONVERTER_VERSION = "wordpress-text-pilot-2026-11-19.1";
const escape = (v) =>
    String(v)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
const hashPattern = /^[a-f0-9]{64}$/;
const slugPattern = /^[a-z0-9][a-z0-9-]{1,158}[a-z0-9]$/;

export function canonical(value) {
    if (
        value === null ||
        typeof value === "string" ||
        typeof value === "boolean" ||
        (typeof value === "number" && Number.isSafeInteger(value))
    )
        return JSON.stringify(value);
    if (Array.isArray(value))
        return "[" + Array.from(value, canonical).join(",") + "]";
    if (
        value &&
        typeof value === "object" &&
        [Object.prototype, null].includes(Object.getPrototypeOf(value))
    )
        return (
            "{" +
            Object.keys(value)
                .sort()
                .map((k) => JSON.stringify(k) + ":" + canonical(value[k]))
                .join(",") +
            "}"
        );
    throw Error("Unsupported canonical value.");
}
export const digest = (value) =>
    crypto.createHash("sha256").update(canonical(value)).digest("hex");
export function entityKey(profile, kind, id) {
    if (
        !/^[a-z][a-z0-9-]{2,63}$/.test(profile.source_instance) ||
        !["post", "category", "tag"].includes(kind) ||
        !Number.isSafeInteger(id) ||
        id < 1
    )
        throw Error("Invalid source identity.");
    return `${profile.source_instance}:${kind}:${id}`;
}
export function sourceTime(raw) {
    if (raw === "0000-00-00 00:00:00" || raw === "") return null;
    if (
        typeof raw !== "string" ||
        !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(raw)
    )
        throw Error("Invalid source UTC timestamp.");
    const d = new Date(raw.replace(" ", "T") + "Z");
    if (
        !Number.isFinite(d.getTime()) ||
        d.toISOString().slice(0, 19) !== raw.replace(" ", "T")
    )
        throw Error("Invalid source UTC calendar date.");
    return d.toISOString();
}

export function convertBody(html, origin) {
    if (typeof html !== "string" || Buffer.byteLength(html) > 8 * 1024 * 1024)
        throw Error("Source body exceeds bound.");
    const fragment = parseFragment(html),
        removed = {},
        unsupported = {},
        images = [],
        links = [];
    const allowed = new Set([
        "p",
        "br",
        "strong",
        "em",
        "b",
        "i",
        "u",
        "ul",
        "ol",
        "li",
        "blockquote",
        "h2",
        "h3",
        "h4",
    ]);
    const wrappers = new Set([
        "#document-fragment",
        "div",
        "section",
        "article",
        "header",
        "footer",
        "main",
        "aside",
        "span",
        "figure",
        "figcaption",
    ]);
    const discard = new Set([
        "script",
        "style",
        "noscript",
        "template",
        "head",
    ]);
    const interactive = new Set([
        "iframe",
        "video",
        "audio",
        "form",
        "object",
        "embed",
        "svg",
        "canvas",
        "input",
        "button",
        "select",
        "textarea",
        "table",
    ]);
    let nodes = 0;
    function render(n, depth = 0) {
        if (++nodes > 100000 || depth > 128)
            throw Error("Source DOM exceeds bound.");
        if (n.nodeName === "#text") return escape(n.value);
        if (n.nodeName === "#comment") return "";
        if (discard.has(n.nodeName)) {
            removed[n.nodeName] = (removed[n.nodeName] ?? 0) + 1;
            return "";
        }
        if (interactive.has(n.nodeName))
            unsupported[n.nodeName] = (unsupported[n.nodeName] ?? 0) + 1;
        const attrs = Object.fromEntries(
            (n.attrs ?? []).map((a) => [a.name, a.value]),
        );
        if (n.nodeName === "img") {
            images.push({
                ordinal: images.length,
                src: attrs.src ?? attrs["data-src"] ?? "",
                alt: attrs.alt ?? "",
            });
            return "";
        }
        const children = (n.childNodes ?? [])
            .map((c) => render(c, depth + 1))
            .join("");
        if (n.nodeName === "a") {
            try {
                const url = new URL(attrs.href, origin);
                if (
                    attrs.href &&
                    ["http:", "https:", "mailto:", "tel:"].includes(
                        url.protocol,
                    ) &&
                    !url.username &&
                    !url.password
                ) {
                    links.push(url.href);
                    return `<a href="${escape(url.href)}">${children}</a>`;
                }
            } catch {
                /* Retain visible text without unsafe navigation. */
            }
            removed.unsafe_link = (removed.unsafe_link ?? 0) + 1;
            return children;
        }
        const name = { h1: "h2", h5: "h4", h6: "h4" }[n.nodeName] ?? n.nodeName;
        if (allowed.has(name))
            return name === "br" ? "<br>" : `<${name}>${children}</${name}>`;
        if (!wrappers.has(name) && !interactive.has(name))
            unsupported[name] = (unsupported[name] ?? 0) + 1;
        return [
            "div",
            "section",
            "article",
            "header",
            "footer",
            "main",
            "aside",
            "tr",
            "td",
            "th",
        ].includes(n.nodeName)
            ? "\n" + children + "\n"
            : children;
    }
    const body = render(fragment).trim();
    const visible = (n) =>
        discard.has(n.nodeName) || n.nodeName === "#comment"
            ? ""
            : n.nodeName === "#text"
              ? n.value
              : (n.childNodes ?? []).map(visible).join("");
    const textRetained =
        visible(fragment).replace(/\s+/gu, "") ===
        visible(parseFragment(body)).replace(/\s+/gu, "");
    const shortcodes = [
        ...html.matchAll(/\[(?:\/?[a-z][a-z0-9_-]*)(?:\s[^\]]*)?\]/gi),
    ].map((m) => m[0]);
    return {
        html: body,
        text_retained: textRetained,
        images,
        links: [...new Set(links)],
        shortcodes: [...new Set(shortcodes)],
        removed,
        unsupported,
    };
}

export function groupsFromOptions(options, profile) {
    const values = new Map();
    for (const row of options) {
        if (values.has(row.option_name))
            throw Error("Duplicate source option.");
        values.set(row.option_name, row.option_value);
    }
    const groups = {};
    for (const group of profile.rule_groups) {
        if (!/^[a-z][a-z_]+$/.test(group))
            throw Error("Invalid configured source group.");
        const count = values.get("options_" + group);
        if (
            typeof count !== "string" ||
            !/^(0|[1-9][0-9]{0,2})$/.test(count) ||
            Number(count) > 100
        )
            throw Error("Missing/invalid source repeater count.");
        const ids = [];
        for (let i = 0; i < Number(count); i++) {
            const value = values.get(`options_${group}_${i}_article`);
            if (typeof value !== "string" || !/^[1-9][0-9]{0,8}$/.test(value))
                throw Error("Missing/invalid article pointer.");
            ids.push(Number(value));
        }
        if (
            new Set(ids).size !== ids.length ||
            [...values.keys()].filter((k) =>
                new RegExp(`^options_${group}_[0-9]+_article$`).test(k),
            ).length !== ids.length
        )
            throw Error("Duplicate/incomplete repeater pointers.");
        groups[group] = ids.sort((a, b) => a - b);
    }
    return groups;
}

export function normalizePilot({
    profile,
    posts,
    metadata,
    terms,
    relationships,
    options,
}) {
    if (
        profile.schema_version !== 1 ||
        profile.publication_policy !== "draft_only_no_apply" ||
        !["en", "fa"].includes(profile.language) ||
        !Array.isArray(profile.pilot_ids) ||
        profile.pilot_ids.length !== 11 ||
        new Set(profile.pilot_ids).size !== 11
    )
        throw Error("Expected the fixed stabilization pilot.");
    const profileHash = digest({ profile, converter: CONVERTER_VERSION });
    const groups = groupsFromOptions(options, profile),
        postMap = new Map(),
        taxonomy = new Map(),
        byTerm = new Map();
    for (const post of posts) {
        if (postMap.has(post.ID)) throw Error("Duplicate source post.");
        postMap.set(post.ID, post);
    }
    for (const t of terms) {
        if (
            !["category", "post_tag"].includes(t.taxonomy) ||
            taxonomy.has(t.term_taxonomy_id) ||
            byTerm.has(t.term_id)
        )
            throw Error("Ambiguous source taxonomy.");
        taxonomy.set(t.term_taxonomy_id, t);
        byTerm.set(t.term_id, t);
    }
    const related = new Map(),
        meta = new Map(),
        needed = new Set();
    for (const link of relationships) {
        if (!profile.pilot_ids.includes(link.object_id)) continue;
        if (!taxonomy.has(link.term_taxonomy_id))
            throw Error("Missing linked source term.");
        const list = related.get(link.object_id) ?? [];
        if (list.includes(link.term_taxonomy_id))
            throw Error("Duplicate term relationship.");
        list.push(link.term_taxonomy_id);
        related.set(link.object_id, list);
        needed.add(taxonomy.get(link.term_taxonomy_id).term_id);
    }
    function ancestors(id, trail = new Set()) {
        if (trail.has(id) || trail.size > 30)
            throw Error("Source category cycle/depth.");
        const term = byTerm.get(id);
        if (!term) throw Error("Missing source category ancestor.");
        if (term.parent !== 0) {
            if (
                term.taxonomy !== "category" ||
                byTerm.get(term.parent)?.taxonomy !== "category"
            )
                throw Error("Invalid taxonomy parent.");
            needed.add(term.parent);
            ancestors(term.parent, new Set([...trail, id]));
        }
    }
    for (const id of [...needed]) ancestors(id);
    for (const row of metadata) {
        if (!profile.pilot_ids.includes(row.post_id)) continue;
        const list = meta.get(row.post_id) ?? [];
        list.push(row);
        meta.set(row.post_id, list);
    }
    const records = [];
    for (const id of [...needed].sort((a, b) => a - b)) {
        const term = byTerm.get(id),
            kind = term.taxonomy === "post_tag" ? "tag" : "category";
        const description = convertBody(
            term.description,
            profile.source_origin,
        );
        const plain = parseFragment(description.html);
        const text = (n) =>
            n.nodeName === "#text"
                ? n.value
                : (n.childNodes ?? []).map(text).join("");
        const draft = {
            kind,
            slug: slugPattern.test(term.slug) ? term.slug : `wp-${kind}-${id}`,
            labels: { [profile.language]: term.name },
            descriptions: { [profile.language]: text(plain).trim() },
            parent_key:
                term.parent === 0
                    ? null
                    : entityKey(profile, "category", term.parent),
        };
        const holds = [
            ...(Array.from(term.name).length > 200 ||
            Array.from(draft.descriptions[profile.language]).length > 1000
                ? ["taxonomy_text_over_bound"]
                : []),
        ];
        records.push({
            key: entityKey(profile, kind, id),
            kind,
            source_id: id,
            source_hash: digest(term),
            source_modified_utc: null,
            profile_hash: profileHash,
            transform_hash: digest(draft),
            draft,
            draft_holds: holds,
            publication_holds: [],
            recommendation_groups: [],
            source_provenance: term,
        });
    }
    for (const id of profile.pilot_ids) {
        const post = postMap.get(id);
        if (!post) throw Error("Pilot source post missing.");
        const converted = convertBody(post.post_content, profile.source_origin),
            termKeys = (related.get(id) ?? [])
                .map((t) => {
                    const term = taxonomy.get(t);
                    return entityKey(
                        profile,
                        term.taxonomy === "post_tag" ? "tag" : "category",
                        term.term_id,
                    );
                })
                .sort();
        const selectedMeta = (meta.get(id) ?? []).sort(
            (a, b) => a.meta_id - b.meta_id,
        );
        const taxonomyFingerprints = termKeys.map((key) => ({
            key,
            transform_hash: records.find((r) => r.key === key).transform_hash,
        }));
        const memberships = Object.entries(groups)
            .filter(([, ids]) => ids.includes(id))
            .map(([name]) => name)
            .sort();
        const draft = {
            slug: slugPattern.test(post.post_name)
                ? post.post_name
                : `wp-post-${id}`,
            translations: {
                [profile.language]: {
                    title: post.post_title,
                    body_html: converted.html,
                    seo: {
                        title: "",
                        description: "",
                        keywords: "",
                        schema_json: "",
                        canonical_url: "",
                    },
                },
            },
            health_references: [],
            source_links: [],
            term_keys: termKeys,
            intent: "draft",
        };
        const draftHolds = [],
            publicationHolds = [];
        if (post.post_type !== "post" || post.post_status !== "publish")
            draftHolds.push("out_of_scope_source_state");
        if (!converted.text_retained) draftHolds.push("visible_text_loss");
        if (
            !post.post_title.trim() ||
            Array.from(post.post_title).length > 200 ||
            converted.html.length > 250000 ||
            Buffer.byteLength(converted.html) > 1000000
        )
            draftHolds.push("article_text_over_bound_or_incomplete");
        if (converted.images.length)
            publicationHolds.push("inline_media_not_admitted");
        if (converted.shortcodes.length)
            publicationHolds.push("unconverted_source_shortcodes");
        if (Object.keys(converted.unsupported).length)
            publicationHolds.push("unsupported_source_elements");
        const modified = sourceTime(post.post_modified_gmt);
        if (modified === null) draftHolds.push("source_modified_utc_missing");
        const provenance = {
            post,
            metadata: selectedMeta,
            taxonomy_fingerprints: taxonomyFingerprints,
            recommendation_groups: memberships,
        };
        records.push({
            key: entityKey(profile, "post", id),
            kind: "post",
            source_id: id,
            source_hash: digest(provenance),
            source_modified_utc: modified,
            profile_hash: profileHash,
            transform_hash: digest({
                draft,
                memberships,
                publicationHolds,
                taxonomy: taxonomyFingerprints,
            }),
            draft,
            draft_holds: draftHolds,
            publication_holds: publicationHolds,
            recommendation_groups: memberships,
            taxonomy_fingerprints: taxonomyFingerprints,
            deferred: {
                images: converted.images,
                shortcodes: converted.shortcodes,
                unsupported: converted.unsupported,
                removed: converted.removed,
            },
            seo_mapping: {
                policy: "no_inferred_seo",
                missing_fields: [
                    "title",
                    "description",
                    "keywords",
                    "schema_json",
                    "canonical_url",
                ],
                source_metadata_keys_preserved: selectedMeta
                    .filter((m) => /seo|focuskw|synonym/i.test(m.meta_key))
                    .map((m) => m.meta_key)
                    .sort(),
            },
            source_provenance: provenance,
            text_retained: converted.text_retained,
        });
    }
    return {
        scope: "stabilization_pilot_only_no_apply",
        profile_hash: profileHash,
        groups,
        records,
    };
}

export function planSync(records, targets, bindings = []) {
    if (records.length > 500 || targets.length > 2000 || bindings.length > 500)
        throw Error("Planning bound exceeded.");
    const byId = new Map(),
        bySlug = new Map(),
        bySource = new Map(),
        boundTargets = new Set(),
        seen = new Set(),
        candidateSlugs = new Map();
    for (const r of records) {
        const slug = `${r.kind}:${r.draft.slug}`;
        candidateSlugs.set(slug, (candidateSlugs.get(slug) ?? 0) + 1);
    }
    for (const t of targets) {
        if (
            !["post", "category", "tag", "topic"].includes(t.kind) ||
            !/^[0-9a-hjkmnp-tv-z]{26}$/i.test(t.target_id) ||
            typeof t.slug !== "string" ||
            !t.slug ||
            !hashPattern.test(t.content_hash) ||
            typeof t.archived !== "boolean" ||
            !Number.isSafeInteger(t.revision) ||
            t.revision < 1
        )
            throw Error("Invalid target catalog.");
        const id = `${t.kind}:${t.target_id}`,
            slug = `${t.kind}:${t.slug}`;
        if (byId.has(id) || bySlug.has(slug))
            throw Error("Ambiguous target catalog.");
        byId.set(id, t);
        bySlug.set(slug, t);
    }
    for (const b of bindings) {
        if (
            bySource.has(b.key) ||
            boundTargets.has(b.target_id) ||
            !Number.isSafeInteger(b.target_revision) ||
            b.target_revision < 1 ||
            !(
                b.source_modified_utc === null ||
                /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(
                    b.source_modified_utc,
                )
            ) ||
            ![
                b.source_hash,
                b.transform_hash,
                b.profile_hash,
                b.target_hash,
                b.target_fingerprint,
            ].every((h) => hashPattern.test(h))
        )
            throw Error("Invalid/duplicate binding.");
        bySource.set(b.key, b);
        boundTargets.add(b.target_id);
    }
    const rows = [];
    for (const r of records) {
        if (
            seen.has(r.key) ||
            ![r.source_hash, r.transform_hash, r.profile_hash].every((h) =>
                hashPattern.test(h),
            )
        )
            throw Error("Invalid/duplicate candidate.");
        seen.add(r.key);
        if (
            r.source_hash !== digest(r.source_provenance) ||
            r.transform_hash !==
                digest(
                    r.kind === "post"
                        ? {
                              draft: r.draft,
                              memberships: r.recommendation_groups,
                              publicationHolds: r.publication_holds,
                              taxonomy: r.taxonomy_fingerprints,
                          }
                        : r.draft,
                )
        )
            throw Error("Candidate integrity differs.");
        const binding = bySource.get(r.key),
            target = binding && byId.get(`${r.kind}:${binding.target_id}`);
        let status,
            reason,
            refresh = false;
        if (r.draft_holds.length) {
            status = "held";
            reason = r.draft_holds.join(",");
        } else if (candidateSlugs.get(`${r.kind}:${r.draft.slug}`) > 1) {
            status = "conflict";
            reason = "duplicate_source_slug";
        } else if (!binding) {
            status = bySlug.has(`${r.kind}:${r.draft.slug}`)
                ? "conflict"
                : "new";
            reason =
                status === "new"
                    ? "unbound_source_identity"
                    : "unbound_slug_collision";
        } else if (!target) {
            status = "conflict";
            reason = "bound_target_missing";
        } else if (target.archived) {
            status = "conflict";
            reason = "target_archived";
        } else if (
            target.content_hash !== binding.target_hash ||
            target.revision !== binding.target_revision
        ) {
            status = "conflict";
            reason = "local_target_edit";
        } else if (digest(target) !== binding.target_fingerprint) {
            status = "conflict";
            reason = "local_target_state_changed";
        } else if (
            bySlug.has(`${r.kind}:${r.draft.slug}`) &&
            bySlug.get(`${r.kind}:${r.draft.slug}`).target_id !==
                target.target_id
        ) {
            status = "conflict";
            reason = "changed_slug_collision";
        } else if (r.profile_hash !== binding.profile_hash) {
            status = "held";
            reason = "mapping_profile_changed";
        } else if (
            r.source_hash === binding.source_hash &&
            r.transform_hash !== binding.transform_hash
        ) {
            status = "held";
            reason = "unversioned_transformation_change";
        } else if (
            r.source_hash !== binding.source_hash &&
            r.transform_hash !== binding.transform_hash &&
            (r.source_modified_utc === null ||
                binding.source_modified_utc === null)
        ) {
            status = "held";
            reason = "source_clock_unavailable";
        } else if (
            r.source_hash !== binding.source_hash &&
            r.source_modified_utc !== null &&
            binding.source_modified_utc !== null &&
            r.source_modified_utc <= binding.source_modified_utc
        ) {
            status = "held";
            reason = "stale_or_ambiguous_source_clock";
        } else if (r.transform_hash === binding.transform_hash) {
            status = "unchanged";
            reason =
                r.source_hash === binding.source_hash
                    ? "exact_replay"
                    : "source_metadata_only";
            refresh = r.source_hash !== binding.source_hash;
        } else {
            status = "update";
            reason = "source_change_to_new_draft";
        }
        rows.push({
            key: r.key,
            source_id: r.source_id,
            kind: r.kind,
            slug: r.draft.slug,
            status,
            reason,
            target_id: target?.target_id ?? null,
            expected_target_revision: target?.revision ?? null,
            published_version_preserved: target?.published_version ?? null,
            intent: r.kind === "post" ? "draft" : "taxonomy_version",
            dependencies:
                r.kind === "post"
                    ? [...r.draft.term_keys]
                    : r.draft.parent_key
                      ? [r.draft.parent_key]
                      : [],
            binding_refresh_needed: refresh,
            publication_holds: r.publication_holds,
            recommendation_review_required:
                status !== "unchanged" && r.recommendation_groups.length > 0,
            automatic_rule_retargeting: false,
            apply_authorized: false,
        });
    }
    // A child cannot be planned as writable while its taxonomy/ancestor is unresolved.
    const rowByKey = new Map(rows.map((r) => [r.key, r]));
    for (let pass = 0; pass < rows.length; pass++) {
        let changed = false;
        for (const row of rows) {
            if (!["new", "update", "unchanged"].includes(row.status)) continue;
            const blocked = row.dependencies.filter(
                (key) =>
                    !rowByKey.has(key) ||
                    ["conflict", "held"].includes(rowByKey.get(key).status),
            );
            if (blocked.length) {
                row.status = "held";
                row.reason = "taxonomy_dependency_unresolved";
                row.blocked_dependencies = blocked;
                row.binding_refresh_needed = false;
                changed = true;
            }
        }
        if (!changed) break;
    }
    // Missing source rows never become deletion/archive actions.
    return {
        scope: "pure_sync_plan_no_apply",
        rows,
        missing_source_bindings: bindings
            .filter((b) => !seen.has(b.key))
            .map((b) => b.key),
        counts: Object.fromEntries(
            ["new", "unchanged", "update", "conflict", "held"].map((s) => [
                s,
                rows.filter((r) => r.status === s).length,
            ]),
        ),
        deletions: 0,
        writes: 0,
    };
}
