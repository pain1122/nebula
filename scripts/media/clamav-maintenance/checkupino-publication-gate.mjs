import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { publicationStatus } from "./clamav-publication-status.mjs";

// Preserve the existing medical and editorial freshness policy. The generic
// NebulaNV six/seven-day maintenance policy is not Checkupino scan admission.
export const MAX_DEFINITION_AGE_MS = 48 * 60 * 60 * 1000;
export async function checkupinoPublicationGate(directory, dependencies = {}) {
    const result = await publicationStatus(directory, {
        ...dependencies,
        layout: "detached-cvd",
    });
    const daily = result.files.find((file) => file.name === "daily.cvd");
    const observed = Date.parse(result.observedAt ?? "");
    const age = observed - Date.parse(daily.builtAt);
    const ageAccepted =
        Number.isFinite(age) && age >= -300000 && age <= MAX_DEFINITION_AGE_MS;
    const blockers = [];
    if (result.status !== "MATCHES_ADVERTISED_CURRENT_SET")
        blockers.push(result.status);
    if (!ageAccepted) blockers.push("CHECKUPINO_48H_FRESHNESS_REQUIRED");
    return {
        ...result,
        publicationStatus: result.status,
        status: blockers.length
            ? "CHECKUPINO_PUBLICATION_HOLD"
            : "CHECKUPINO_PUBLICATION_MATCH_ONLY",
        maxDefinitionAgeMs: MAX_DEFINITION_AGE_MS,
        blockers,
        maintenanceAccepted: false,
        activated: false,
    };
}

if (
    process.argv[1] &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
    try {
        assert.equal(
            process.argv.length,
            3,
            "usage: node scripts/media/clamav-maintenance/checkupino-publication-gate.mjs <staged-definition-directory>",
        );
        const result = await checkupinoPublicationGate(process.argv[2]);
        console.log(JSON.stringify(result));
        process.exitCode =
            result.status === "CHECKUPINO_PUBLICATION_MATCH_ONLY" ? 0 : 1;
    } catch (error) {
        console.error(
            JSON.stringify({
                status: "CHECKUPINO_PUBLICATION_HOLD",
                error: error.message,
                maintenanceAccepted: false,
                activated: false,
            }),
        );
        process.exitCode = 1;
    }
}
