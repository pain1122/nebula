import assert from "node:assert/strict";
import {
    lstatSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    realpathSync,
    writeFileSync,
} from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import {
    canonical,
    createManifest,
    bundleEngine,
    DETACHED_BUNDLE_FORMAT,
    LEGACY_BUNDLE_FORMAT,
    inspectBundleSet,
    keyFingerprint,
    readJson,
    sha256,
    signManifest,
    snapshotSet,
    statusReport,
    transitionRequest,
    validateBaseline,
    validateNativeSet,
    verifyManifest,
    writeReceipt,
} from "./clamav-maintenance.mjs";

function boundedFile(file, maximum) {
    const meta = lstatSync(file);
    assert(
        meta.isFile() && !meta.isSymbolicLink() && meta.size <= maximum,
        "file_input_invalid",
    );
    return readFileSync(file);
}
function bundleInputs(directory, format) {
    assert(
        lstatSync(directory).isDirectory() &&
            !lstatSync(directory).isSymbolicLink(),
        "bundle_directory_invalid",
    );
    assert.deepEqual(
        readdirSync(directory).sort(),
        ["definitions", "manifest.json", "manifest.sig"],
        "bundle_unexpected_files",
    );
    return {
        manifest: readJson(path.join(directory, "manifest.json"), true),
        signature: boundedFile(path.join(directory, "manifest.sig"), 64),
        ...inspectBundleSet(path.join(directory, "definitions"), format),
    };
}

/** Request paths are operator-supplied; trust/baseline/key files must be outside the transferred bundle. */
export function executeRequest(
    action,
    request,
    evidenceDirectory,
    dependencies = {},
) {
    const native = dependencies.native ?? validateNativeSet;
    const now = dependencies.now ?? Date.now();
    assert(
        ["export", "verify", "status", "transition-request"].includes(action),
        "maintenance_action_invalid",
    );
    assert(
        typeof request.actor === "string" &&
            /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(request.actor),
        "operator_identity_required",
    );
    const common = {
        format: "nebula-clamav-receipt-v1",
        action,
        actor: request.actor,
        observedAt: new Date(now).toISOString(),
        requestSha256: sha256(canonical(request)),
    };
    if (action === "status") {
        const baseline = readJson(request.baseline);
        validateBaseline(baseline);
        assert.equal(
            request.installationId,
            baseline.installationId,
            "installation_mismatch",
        );
        assert.equal(
            request.updateMode,
            baseline.mode,
            "mode_transition_required",
        );
        return {
            ...common,
            status: "OBSERVATION_ONLY",
            installationId: baseline.installationId,
            freshness: statusReport({
                updateMode: request.updateMode,
                now,
                dailyBuiltAt: request.dailyBuiltAt,
                lastMaintenanceCompletedAt: request.lastMaintenanceCompletedAt,
            }),
            integrity: "not_verified",
            diskLoadedAgreement: "not_verified",
            updateOwnership: "not_verified",
        };
    }
    if (action === "transition-request") {
        const baseline = readJson(request.baseline);
        const transition = transitionRequest({ ...request, baseline, now });
        writeFileSync(
            path.join(evidenceDirectory, "transition-request.json"),
            `${canonical(transition)}\n`,
            { flag: "wx", mode: 0o600 },
        );
        return { ...common, status: "TRANSITION_REQUEST_ONLY", ...transition };
    }
    const format = Object.hasOwn(request, "bundleFormat")
        ? request.bundleFormat
        : LEGACY_BUNDLE_FORMAT;
    const engine = bundleEngine(format);
    const detached = format === DETACHED_BUNDLE_FORMAT;
    if (action === "export") {
        const acquisition = readJson(request.acquisitionReceipt);
        assert.equal(
            acquisition.format,
            detached
                ? "nebula-freshclam-acquisition-v2"
                : "nebula-freshclam-acquisition-v1",
            "acquisition_receipt_invalid",
        );
        assert.equal(acquisition.engine, engine, "acquisition_engine_mismatch");
        assert.equal(
            acquisition.exporterId,
            request.exporterId,
            "acquisition_exporter_mismatch",
        );
        assert.equal(acquisition.exitCode, 0, "acquisition_failed");
        assert.equal(
            acquisition.officialFreshClam,
            true,
            "official_acquisition_required",
        );
        assert.equal(acquisition.cooldownSkipped, false, "acquisition_skipped");
        assert.equal(
            acquisition.updaterStopped,
            true,
            "acquisition_writer_must_be_stopped",
        );
        const bundle = path.join(evidenceDirectory, "bundle");
        mkdirSync(bundle, { mode: 0o700 });
        const directory = path.join(bundle, "definitions");
        const snapshot = snapshotSet(request.definitions, directory, format);
        if (detached)
            assert.deepEqual(
                snapshot,
                acquisition.definitionSet,
                "acquisition_definition_set_mismatch",
            );
        const manifest = createManifest({
            directory,
            format,
            exporterId: request.exporterId,
            sequence: request.sequence,
            acquiredAt: acquisition.completedAt,
            acquisitionReceiptSha256: sha256(canonical(acquisition)),
            now,
        });
        const privateKey = boundedFile(request.privateKey, 16384);
        const signature = signManifest(manifest, privateKey);
        const nativeResult = native({
            directory,
            ...(detached ? { format } : {}),
            sigtool: request.sigtool,
            clamscan: request.clamscan,
        });
        assert.deepEqual(
            inspectBundleSet(directory, format),
            {
                files: manifest.files,
                ...(detached
                    ? { detachedSignatures: manifest.detachedSignatures }
                    : {}),
            },
            "export_candidate_changed",
        );
        writeFileSync(path.join(bundle, "manifest.json"), canonical(manifest), {
            flag: "wx",
            mode: 0o600,
        });
        writeFileSync(path.join(bundle, "manifest.sig"), signature, {
            flag: "wx",
            mode: 0o600,
        });
        return {
            ...common,
            status: "EXPORTED_CANDIDATE",
            bundleId: manifest.bundleId,
            manifestSha256: sha256(canonical(manifest)),
            exporterKeySha256: keyFingerprint(privateKey),
            bundle,
            nativeResult,
            acquisitionTrust: "signed_operator_attestation_not_network_proof",
        };
    }
    const trust = readJson(request.trust);
    const trustedFormat = Object.hasOwn(trust, "bundleFormat")
        ? trust.bundleFormat
        : LEGACY_BUNDLE_FORMAT;
    assert.equal(trustedFormat, format, "trusted_bundle_format_mismatch");
    assert.equal(
        trust.format,
        "nebula-clamav-trust-v1",
        "trust_format_invalid",
    );
    assert.equal(
        request.installationId,
        trust.installationId,
        "trust_installation_mismatch",
    );
    // Never accept a trust root or replay baseline shipped inside the same untrusted bundle.
    const root = realpathSync(request.bundle);
    for (const file of [request.trust, request.baseline, trust.publicKey]) {
        const relative = path.relative(root, realpathSync(file));
        assert(
            relative === ".." ||
                relative.startsWith(`..${path.sep}`) ||
                path.isAbsolute(relative),
            "trust_material_inside_bundle",
        );
    }
    const publicKey = boundedFile(trust.publicKey, 16384);
    assert.equal(
        keyFingerprint(publicKey),
        trust.keySha256,
        "trusted_key_fingerprint_mismatch",
    );
    const baseline = readJson(request.baseline);
    const input = bundleInputs(request.bundle, format);
    const verified = verifyManifest({
        ...input,
        expectedFormat: format,
        publicKey,
        pinnedKeySha256: trust.keySha256,
        expectedExporterId: trust.exporterId,
        installationId: request.installationId,
        updateMode: request.updateMode,
        baseline,
        now,
    });
    const staged = path.join(evidenceDirectory, "candidate");
    snapshotSet(path.join(request.bundle, "definitions"), staged, format);
    assert.deepEqual(
        inspectBundleSet(staged, format),
        {
            files: input.manifest.files,
            ...(detached
                ? { detachedSignatures: input.manifest.detachedSignatures }
                : {}),
        },
        "candidate_changed_during_transfer",
    );
    const nativeResult = native({
        directory: staged,
        ...(detached ? { format } : {}),
        sigtool: request.sigtool,
        clamscan: request.clamscan,
    });
    // Candidate validation must not overwrite baseline, cooldown, active definitions or mode.
    return {
        ...common,
        status: "VERIFIED_CANDIDATE_ONLY",
        ...verified,
        bundleId: input.manifest.bundleId,
        baselineSha256: sha256(canonical(baseline)),
        trustedKeySha256: trust.keySha256,
        nativeResult,
        candidate: staged,
    };
}

export function main(args = process.argv.slice(2), dependencies = {}) {
    const [action, requestFile, evidenceRoot, ...extra] = args;
    assert(
        args.length === 3 && !extra.length,
        "usage: node scripts/media/clamav-maintenance/clamav-maintenance-cli.mjs <export|verify|status|transition-request> <request.json> <existing-owned-evidence-directory>",
    );
    assert(
        lstatSync(evidenceRoot).isDirectory() &&
            !lstatSync(evidenceRoot).isSymbolicLink(),
        "evidence_root_invalid",
    );
    const directory = mkdtempSync(
        path.join(
            realpathSync(evidenceRoot),
            `${action === "export" ? "export" : "review"}-`,
        ),
    );
    let request;
    try {
        request = readJson(requestFile);
        const result = executeRequest(action, request, directory, dependencies);
        writeReceipt(directory, result);
        return {
            status: result.status,
            evidence: directory,
            exitCode: 0,
            maintenanceAccepted: false,
        };
    } catch (error) {
        writeReceipt(directory, {
            format: "nebula-clamav-receipt-v1",
            action: typeof action === "string" ? action : null,
            status: "STOP_REVIEW",
            observedAt: new Date().toISOString(),
            requestSha256: request ? sha256(canonical(request)) : null,
            actor:
                typeof request?.actor === "string" && request.actor.length <= 80
                    ? request.actor
                    : null,
            error: error.message,
            commands: error.commands ?? [],
            maintenanceAccepted: false,
        });
        return {
            status: "STOP_REVIEW",
            error: error.message,
            evidence: directory,
            exitCode: 1,
        };
    }
}
if (
    process.argv[1] &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
    try {
        const result = main();
        process.stdout.write(`${JSON.stringify(result)}\n`);
        process.exitCode = result.exitCode;
    } catch (error) {
        process.stderr.write(
            `${JSON.stringify({ status: "STOP_REVIEW", error: error.message })}\n`,
        );
        process.exitCode = 1;
    }
}
