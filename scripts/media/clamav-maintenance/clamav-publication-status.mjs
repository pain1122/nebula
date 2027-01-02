import assert from "node:assert/strict";
import { resolveTxt } from "node:dns/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateClamavFreshness } from "./clamav-maintenance-policy.ts";
import { inspectSet } from "./clamav-maintenance.mjs";
import { inspectDetachedCvdSet } from "./clamav-detached-cvd.mjs";

export const CLAMAV_PUBLICATION_RECORD = "current.cvd.clamav.net";
// FreshClam's published DNS-record freshness rule; this is not database age.
const RECORD_MAX_AGE_MS = 3 * 60 * 60 * 1000;
const DATABASES = ["main", "daily", "bytecode"];

export function parsePublicationRecord(records, now) {
    assert(Number.isFinite(now), "publication_clock_invalid");
    assert(
        Array.isArray(records) &&
            records.length === 1 &&
            Array.isArray(records[0]) &&
            records[0].length &&
            records[0].every((segment) => typeof segment === "string"),
        "publication_record_ambiguous_or_missing",
    );
    const record = records[0].join("");
    const fields = record.split(":");
    assert(
        fields.length === 8 &&
            /^\d+\.\d+\.\d+$/.test(fields[0]) &&
            fields.slice(1).every((field) => /^\d+$/.test(field)),
        "publication_record_malformed",
    );
    const numbers = fields.slice(1).map(Number);
    assert(
        numbers.every(Number.isSafeInteger),
        "publication_record_number_invalid",
    );
    const publishedAt = numbers[2] * 1000;
    assert(
        Number.isSafeInteger(publishedAt) &&
            publishedAt > 0 &&
            publishedAt <= now &&
            now - publishedAt < RECORD_MAX_AGE_MS,
        "publication_record_time_invalid_or_stale",
    );
    const versions = {
        main: numbers[0],
        daily: numbers[1],
        bytecode: numbers[6],
    };
    assert(
        DATABASES.every((name) => versions[name] > 0),
        "publication_version_invalid",
    );
    return {
        record,
        advertisedEngine: fields[0],
        publishedAt: new Date(publishedAt).toISOString(),
        versions,
    };
}

/** Read-only preflight. A matching DNS observation is not signature integrity, owner trust,
 * daemon agreement, replay acceptance, engine security approval or activation. */
export async function publicationStatus(
    directory,
    { lookup = resolveTxt, clock = Date.now, layout = "legacy" } = {},
) {
    assert(
        ["legacy", "detached-cvd"].includes(layout),
        "publication_layout_invalid",
    );
    const inspect = () =>
        layout === "detached-cvd"
            ? inspectDetachedCvdSet(directory)
            : { files: inspectSet(directory), detachedSignatures: [] };
    const candidate = inspect();
    const { files, detachedSignatures } = candidate;
    const candidateVersions = Object.fromEntries(
        files.map((file) => [file.name.split(".")[0], file.version]),
    );
    const base = {
        layout,
        candidateVersions,
        files,
        detachedSignatures,
        integrity: "not_verified",
        diskLoadedAgreement: "not_verified",
        maintenanceAccepted: false,
        activated: false,
    };
    let published;
    let now;
    try {
        const records = await lookup(CLAMAV_PUBLICATION_RECORD);
        now = clock();
        published = parsePublicationRecord(records, now);
    } catch (error) {
        return {
            ...base,
            status: "PUBLICATION_UNKNOWN",
            publicationRecord: null,
            issue:
                error instanceof Error
                    ? error.message
                    : "publication_lookup_failed",
        };
    }
    assert.deepEqual(inspect(), candidate, "publication_candidate_changed");
    const daily = files.find((file) => file.name.startsWith("daily."));
    const freshness = evaluateClamavFreshness({
        updateMode: "offline",
        now,
        dailyBuiltAt: daily.builtAt,
    });
    const lag = Object.fromEntries(
        DATABASES.map((name) => [
            name,
            published.versions[name] - candidateVersions[name],
        ]),
    );
    const matches = DATABASES.every((name) => lag[name] === 0);
    return {
        ...base,
        observedAt: new Date(now).toISOString(),
        publicationRecord: published,
        freshness,
        lag,
        status:
            matches && freshness.status === "current"
                ? "MATCHES_ADVERTISED_CURRENT_SET"
                : "PUBLICATION_MISMATCH",
    };
}

if (
    process.argv[1] &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
    try {
        assert(
            process.argv.length === 3 ||
                (process.argv.length === 4 &&
                    process.argv[3] === "--detached-cvd"),
            "usage: node scripts/media/clamav-maintenance/clamav-publication-status.mjs <staged-definition-directory> [--detached-cvd]",
        );
        const layout =
            process.argv[3] === "--detached-cvd" ? "detached-cvd" : "legacy";
        const result = await publicationStatus(process.argv[2], { layout });
        process.stdout.write(JSON.stringify(result) + "\n");
        process.exitCode =
            result.status === "MATCHES_ADVERTISED_CURRENT_SET" ? 0 : 1;
    } catch (error) {
        process.stderr.write(
            JSON.stringify({
                status: "STOP_REVIEW",
                error: error.message,
                maintenanceAccepted: false,
                activated: false,
            }) + "\n",
        );
        process.exitCode = 1;
    }
}
