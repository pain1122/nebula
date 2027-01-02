import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { spawnSync } from "node:child_process";
import {
    createHash,
    createPrivateKey,
    createPublicKey,
    randomUUID,
    sign,
    verify,
} from "node:crypto";
import {
    closeSync,
    constants,
    fstatSync,
    lstatSync,
    openSync,
    readSync,
    readdirSync,
    readFileSync,
    writeFileSync,
    mkdirSync,
    copyFileSync,
    realpathSync,
} from "node:fs";
import path from "node:path";
import { inspectDetachedCvdSet } from "./clamav-detached-cvd.mjs";
// Node 24 type stripping keeps pre-build tooling independent of generated dist.
// Media still consumes the compiled @packages/config producer through pnpm.
import {
    evaluateClamavFreshness,
    resolveClamavUpdateMode,
} from "./clamav-maintenance-policy.ts";
const DATABASES = ["main", "daily", "bytecode"];
const MAX_FILE_BYTES = 1024 * 1024 * 1024;
const MAX_JSON_BYTES = 65536;
const EICAR = Buffer.from(
    "WDVPIVAlQEFQWzRcUFpYNTQoUF4pN0NDKTd9JEVJQ0FSLVNUQU5EQVJELUFOVElWSVJVUy1URVNULUZJTEUhJEgrSCo=",
    "base64",
);
const HEX = /^[a-f0-9]{64}$/;
const ID = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;
const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export function canonical(value) {
    if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
    if (value && typeof value === "object")
        return `{${Object.keys(value)
            .sort()
            .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
            .join(",")}}`;
    const result = JSON.stringify(value);
    assert.notEqual(result, undefined, "unsupported_json_value");
    return result;
}
export function sha256(bytes) {
    return createHash("sha256").update(bytes).digest("hex");
}
function fields(value, expected, label) {
    assert(
        value && typeof value === "object" && !Array.isArray(value),
        `${label}_object`,
    );
    assert.deepEqual(
        Object.keys(value).sort(),
        [...expected].sort(),
        `${label}_fields`,
    );
}
function integer(value, minimum, label) {
    assert(Number.isSafeInteger(value) && value >= minimum, label);
}
function identity(value, label) {
    assert(typeof value === "string" && ID.test(value), label);
}
function timestamp(value, label) {
    assert(
        typeof value === "string" &&
            /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value),
        label,
    );
    const epoch = Date.parse(value);
    assert(
        Number.isFinite(epoch) && new Date(epoch).toISOString() === value,
        label,
    );
    return epoch;
}
export function readJson(file, canonicalOnly = false) {
    const meta = lstatSync(file);
    assert(
        meta.isFile() && !meta.isSymbolicLink() && meta.size <= MAX_JSON_BYTES,
        "json_input_invalid",
    );
    const bytes = readFileSync(file);
    const parsed = JSON.parse(bytes.toString("utf8"));
    if (canonicalOnly)
        assert(
            bytes.equals(Buffer.from(canonical(parsed), "utf8")),
            "manifest_encoding_noncanonical",
        );
    return parsed;
}
export function keyFingerprint(publicKey) {
    const key = createPublicKey(publicKey);
    assert.equal(
        key.asymmetricKeyType,
        "ed25519",
        "trusted_key_must_be_ed25519",
    );
    return sha256(key.export({ type: "spki", format: "der" }));
}

/** Header parsing is metadata inspection, never a native signature verifier. */
export function inspectDatabase(file) {
    const name = path.basename(file);
    assert(
        /^(main|daily|bytecode)\.(cvd|cld)$/.test(name),
        "database_name_invalid",
    );
    const meta = lstatSync(file);
    assert(
        meta.isFile() &&
            !meta.isSymbolicLink() &&
            meta.size > 512 &&
            meta.size <= MAX_FILE_BYTES,
        "database_file_invalid",
    );
    const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
        const opened = fstatSync(fd);
        assert(
            opened.isFile() &&
                opened.ino === meta.ino &&
                opened.size === meta.size,
            "database_changed_before_read",
        );
        const header = Buffer.alloc(512);
        assert.equal(
            readSync(fd, header, 0, 512, 0),
            512,
            "database_header_short",
        );
        const parts = header.toString("ascii").trimEnd().split(":");
        assert(
            parts.length === 9 && parts[0] === "ClamAV-VDB",
            "database_header_invalid",
        );
        for (const index of [2, 3, 4, 8])
            assert(
                /^\d+$/.test(parts[index]),
                "database_header_number_invalid",
            );
        const [version, signatures, functionalityLevel, epoch] = [
            2, 3, 4, 8,
        ].map((index) => Number(parts[index]));
        integer(version, 1, "database_version_invalid");
        integer(signatures, 1, "database_signatures_invalid");
        integer(functionalityLevel, 1, "database_functionality_invalid");
        integer(epoch, 1, "database_timestamp_invalid");
        const builtAt = new Date(epoch * 1000).toISOString();
        const hash = createHash("sha256");
        const chunk = Buffer.alloc(65536);
        let offset = 0;
        let count;
        while ((count = readSync(fd, chunk, 0, chunk.length, offset)) > 0) {
            hash.update(chunk.subarray(0, count));
            offset += count;
        }
        const after = fstatSync(fd);
        assert(
            offset === meta.size &&
                after.size === opened.size &&
                after.mtimeMs === opened.mtimeMs &&
                after.ctimeMs === opened.ctimeMs,
            "database_changed_during_read",
        );
        return {
            name,
            size: meta.size,
            sha256: hash.digest("hex"),
            version,
            signatures,
            functionalityLevel,
            builtAt,
        };
    } finally {
        closeSync(fd);
    }
}
export function inspectSet(directory) {
    assert(
        lstatSync(directory).isDirectory() &&
            !lstatSync(directory).isSymbolicLink(),
        "database_directory_invalid",
    );
    const names = readdirSync(directory).sort();
    assert.equal(names.length, 3, "database_complete_set_required");
    const files = names.map((name) =>
        inspectDatabase(path.join(directory, name)),
    );
    assert.deepEqual(
        files.map((file) => file.name.split(".")[0]).sort(),
        [...DATABASES].sort(),
        "database_duplicate_or_missing",
    );
    assert(
        files.reduce((sum, file) => sum + file.size, 0) <= 2 * MAX_FILE_BYTES,
        "database_set_too_large",
    );
    return files;
}
export const LEGACY_BUNDLE_FORMAT = "nebula-clamav-bundle-v1";
export const DETACHED_BUNDLE_FORMAT = "nebula-clamav-bundle-v2";

export function bundleEngine(format) {
    assert(
        [LEGACY_BUNDLE_FORMAT, DETACHED_BUNDLE_FORMAT].includes(format),
        "bundle_format_invalid",
    );
    return format === DETACHED_BUNDLE_FORMAT ? "1.5.5" : "1.4.6";
}

export function inspectBundleSet(directory, format = LEGACY_BUNDLE_FORMAT) {
    bundleEngine(format);
    return format === DETACHED_BUNDLE_FORMAT
        ? inspectDetachedCvdSet(directory)
        : { files: inspectSet(directory) };
}

function validateManifest(manifest, now, format = LEGACY_BUNDLE_FORMAT) {
    const engine = bundleEngine(format);
    const detached = format === DETACHED_BUNDLE_FORMAT;
    fields(
        manifest,
        [
            "format",
            "bundleId",
            "exporterId",
            "sequence",
            "exportedAt",
            "acquiredAt",
            "acquisitionReceiptSha256",
            "engine",
            "files",
            ...(detached ? ["detachedSignatures"] : []),
        ],
        "manifest",
    );
    assert.equal(manifest.format, format, "bundle_format_mismatch");
    assert(UUID.test(manifest.bundleId), "bundle_id_invalid");
    identity(manifest.exporterId, "exporter_id_invalid");
    integer(manifest.sequence, 1, "export_sequence_invalid");
    assert.equal(manifest.engine, engine, "engine_mismatch");
    assert(
        HEX.test(manifest.acquisitionReceiptSha256),
        "acquisition_receipt_hash_invalid",
    );
    const exported = timestamp(manifest.exportedAt, "export_time_invalid");
    const acquired = timestamp(manifest.acquiredAt, "acquisition_time_invalid");
    assert(
        acquired <= exported && exported <= now,
        "bundle_future_or_unordered_time",
    );
    assert(
        Array.isArray(manifest.files) && manifest.files.length === 3,
        "manifest_complete_set_required",
    );
    for (const file of manifest.files) {
        fields(
            file,
            [
                "name",
                "size",
                "sha256",
                "version",
                "signatures",
                "functionalityLevel",
                "builtAt",
            ],
            "database",
        );
        assert(
            (detached
                ? /^(main|daily|bytecode)\.cvd$/
                : /^(main|daily|bytecode)\.(cvd|cld)$/
            ).test(file.name),
            "database_name_invalid",
        );
        assert(HEX.test(file.sha256), "database_hash_invalid");
        integer(file.size, 513, "database_size_invalid");
        assert(file.size <= MAX_FILE_BYTES, "database_size_invalid");
        integer(file.version, 1, "database_version_invalid");
        integer(file.signatures, 1, "database_signatures_invalid");
        integer(file.functionalityLevel, 1, "database_functionality_invalid");
        assert(
            timestamp(file.builtAt, "database_build_time_invalid") <= acquired,
            "database_newer_than_acquisition",
        );
    }
    assert.deepEqual(
        manifest.files.map((file) => file.name.split(".")[0]).sort(),
        [...DATABASES].sort(),
        "database_duplicate_or_missing",
    );
    assert.deepEqual(
        manifest.files.map((file) => file.name),
        manifest.files.map((file) => file.name).sort(),
        "database_order_invalid",
    );
    if (detached) {
        assert(
            Array.isArray(manifest.detachedSignatures) &&
                manifest.detachedSignatures.length === 3,
            "manifest_detached_set_required",
        );
        for (const [index, sidecar] of manifest.detachedSignatures.entries()) {
            fields(
                sidecar,
                ["name", "database", "version", "size", "sha256"],
                "sidecar",
            );
            const file = manifest.files[index];
            assert.equal(
                sidecar.database,
                file.name,
                "sidecar_database_mismatch",
            );
            assert.equal(
                sidecar.version,
                file.version,
                "sidecar_version_mismatch",
            );
            assert.equal(
                sidecar.name,
                file.name.replace(".cvd", "-" + file.version + ".cvd.sign"),
                "sidecar_name_mismatch",
            );
            integer(sidecar.size, 1, "sidecar_size_invalid");
            assert(sidecar.size <= 1024 * 1024, "sidecar_size_invalid");
            assert(HEX.test(sidecar.sha256), "sidecar_hash_invalid");
        }
    }
    const daily = manifest.files.find((file) => file.name.startsWith("daily."));
    const freshness = evaluateClamavFreshness({
        updateMode: "offline",
        now,
        dailyBuiltAt: daily.builtAt,
    });
    assert.equal(freshness.status, "current", "stale_or_unknown_new_import");
    return freshness;
}
export function createManifest({
    directory,
    exporterId,
    sequence,
    acquiredAt,
    acquisitionReceiptSha256,
    now = Date.now(),
    bundleId = randomUUID(),
    format = LEGACY_BUNDLE_FORMAT,
}) {
    const manifest = {
        format,
        bundleId,
        exporterId,
        sequence,
        acquiredAt,
        acquisitionReceiptSha256,
        exportedAt: new Date(now).toISOString(),
        engine: bundleEngine(format),
        ...inspectBundleSet(directory, format),
    };
    validateManifest(manifest, now, format);
    return manifest;
}
export function signManifest(manifest, privatePem) {
    const key = createPrivateKey(privatePem);
    assert.equal(key.asymmetricKeyType, "ed25519", "signer_must_be_ed25519");
    return sign(null, Buffer.from(canonical(manifest)), key);
}
export function validateBaseline(baseline) {
    fields(
        baseline,
        [
            "format",
            "installationId",
            "mode",
            "revision",
            "exporterId",
            "exporterSequence",
            "lastExportedAt",
            "versions",
            "acceptedBundleIds",
        ],
        "baseline",
    );
    assert.equal(baseline.format, "nebula-clamav-baseline-v1");
    identity(baseline.installationId, "installation_id_invalid");
    resolveClamavUpdateMode(baseline.mode, "production");
    integer(baseline.revision, 1, "baseline_revision_invalid");
    identity(baseline.exporterId, "baseline_exporter_invalid");
    integer(baseline.exporterSequence, 0, "baseline_sequence_invalid");
    if (baseline.lastExportedAt !== null)
        timestamp(baseline.lastExportedAt, "baseline_time_invalid");
    fields(baseline.versions, DATABASES, "baseline_versions");
    for (const value of Object.values(baseline.versions))
        integer(value, 0, "baseline_version_invalid");
    assert(
        Array.isArray(baseline.acceptedBundleIds) &&
            baseline.acceptedBundleIds.every(
                (id) => typeof id === "string" && UUID.test(id),
            ),
        "baseline_bundle_history_invalid",
    );
}
export function verifyManifest({
    manifest,
    signature,
    publicKey,
    pinnedKeySha256,
    expectedExporterId,
    installationId,
    updateMode,
    baseline,
    files,
    detachedSignatures,
    expectedFormat = LEGACY_BUNDLE_FORMAT,
    now = Date.now(),
}) {
    assert(
        HEX.test(pinnedKeySha256) &&
            keyFingerprint(publicKey) === pinnedKeySha256,
        "trusted_key_fingerprint_mismatch",
    );
    assert(
        Buffer.isBuffer(signature) &&
            signature.length === 64 &&
            verify(
                null,
                Buffer.from(canonical(manifest)),
                publicKey,
                signature,
            ),
        "manifest_signature_invalid",
    );
    validateManifest(manifest, now, expectedFormat);
    validateBaseline(baseline);
    assert.equal(
        baseline.installationId,
        installationId,
        "baseline_installation_mismatch",
    );
    assert.equal(
        resolveClamavUpdateMode(updateMode, "production"),
        baseline.mode,
        "mode_transition_required",
    );
    assert.equal(
        manifest.exporterId,
        expectedExporterId,
        "exporter_not_trusted",
    );
    assert.equal(
        baseline.exporterId,
        expectedExporterId,
        "baseline_exporter_mismatch",
    );
    assert(
        manifest.sequence > baseline.exporterSequence &&
            !baseline.acceptedBundleIds.includes(manifest.bundleId),
        "bundle_replay",
    );
    if (baseline.lastExportedAt !== null)
        assert(
            timestamp(manifest.exportedAt) > timestamp(baseline.lastExportedAt),
            "export_time_replay",
        );
    for (const file of manifest.files)
        assert(
            file.version >= baseline.versions[file.name.split(".")[0]],
            "database_downgrade",
        );
    assert.deepEqual(
        files,
        manifest.files,
        "database_bytes_or_metadata_mismatch",
    );
    if (expectedFormat === DETACHED_BUNDLE_FORMAT)
        assert.deepEqual(
            detachedSignatures,
            manifest.detachedSignatures,
            "detached_signature_bytes_or_metadata_mismatch",
        );
    else
        assert.equal(
            detachedSignatures,
            undefined,
            "unexpected_detached_signatures",
        );
    return {
        freshness: evaluateClamavFreshness({
            updateMode: baseline.mode,
            now,
            dailyBuiltAt: manifest.files.find((file) =>
                file.name.startsWith("daily."),
            ).builtAt,
        }),
        configuredMode: baseline.mode,
        manifestSha256: sha256(canonical(manifest)),
        installationId,
        baselineRevision: baseline.revision,
        replayCheckedAgainstBaseline: true,
        acceptedStateAdvanced: false,
        activated: false,
    };
}

/** Local native checks for a staged definition set. */
export function validateNativeSet({
    directory,
    sigtool,
    clamscan,
    timeoutMs,
    format = LEGACY_BUNDLE_FORMAT,
    run = spawnSync,
}) {
    assert(
        path.isAbsolute(sigtool) && path.isAbsolute(clamscan),
        "native_tools_require_absolute_paths",
    );
    if (timeoutMs !== undefined) {
        integer(timeoutMs, 1000, "native_timeout_invalid");
        assert(timeoutMs <= 180000, "native_timeout_too_large");
    }
    const engine = bundleEngine(format);
    const set = inspectBundleSet(directory, format);
    const { files } = set;
    const commands = [];
    function execute(executable, args, input, status) {
        const result = run(executable, args, {
            input,
            encoding: "utf8",
            ...(timeoutMs === undefined ? {} : { timeout: timeoutMs }),
            killSignal: "SIGKILL",
            maxBuffer: 1024 * 1024,
            shell: false,
            env: {
                ...globalThis.process.env,
                LC_ALL: "C",
                LANG: "C",
                TZ: "UTC",
            },
        });
        const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
        commands.push({
            executable,
            args,
            status: result.status,
            signal: result.signal ?? null,
            output,
        });
        const ok =
            !result.error &&
            !result.signal &&
            result.status === status &&
            !/(?:^|\n)(?:LibClamAV\s+)?(?:WARNING|ERROR)\s*:/i.test(output);
        if (!ok) {
            const error = new Error("native_validation_failed");
            error.commands = commands;
            throw error;
        }
        return output;
    }
    try {
        for (const executable of [sigtool, clamscan])
            assert(
                new RegExp(
                    "^ClamAV " + engine.replaceAll(".", "\\.") + "(?:\\s|/|$)",
                ).test(execute(executable, ["--version"], undefined, 0).trim()),
                "native_engine_mismatch",
            );
        for (const file of files) {
            const output = execute(
                sigtool,
                [`--info=${path.join(directory, file.name)}`],
                undefined,
                0,
            );
            assert(
                /^Verification OK\.$/m.test(output),
                "native_verification_marker_missing",
            );
            for (const [label, value] of [
                ["Version", file.version],
                ["Signatures", file.signatures],
                ["Functionality level", file.functionalityLevel],
            ]) {
                assert(
                    new RegExp(`^${label}: ${value}\\r?$`, "m").test(output),
                    "native_header_metadata_mismatch",
                );
            }
            if (format === DETACHED_BUNDLE_FORMAT) {
                const sidecar = set.detachedSignatures.find(
                    (x) => x.database === file.name,
                );
                const verified = execute(
                    sigtool,
                    ["--verify", path.join(directory, file.name)],
                    undefined,
                    0,
                );
                assert(
                    /^verify: Successfully verified file .* signed by 'ClamAV_datafiles_release'\r?$/m.test(
                        verified,
                    ) && verified.includes(sidecar.name),
                    "native_detached_verification_marker_missing",
                );
            }
        }
        const args = [
            `--database=${realpathSync(directory)}`,
            "--official-db-only=yes",
            "--no-summary",
            "-",
        ];
        assert(
            /^stdin: OK\r?$/m.test(
                execute(
                    clamscan,
                    args,
                    Buffer.from("Nebula scanner benign control\n"),
                    0,
                ),
            ),
            "native_benign_control_failed",
        );
        assert(
            /^stdin: .*Eicar.* FOUND\r?$/im.test(
                execute(clamscan, args, EICAR, 1),
            ),
            "native_eicar_control_failed",
        );
        assert.deepEqual(
            inspectBundleSet(directory, format),
            set,
            "candidate_changed_during_native_validation",
        );
        return {
            engine,
            ...(format === DETACHED_BUNDLE_FORMAT
                ? { detachedSignaturesVerified: true }
                : {}),
            perDatabaseVerified: true,
            completeSetLoaded: true,
            benign: true,
            eicar: true,
            commands,
            daemonLoaded: false,
            activated: false,
        };
    } catch (error) {
        error.commands ??= commands;
        throw error;
    }
}
export function transitionRequest({
    baseline,
    expectedRevision,
    expectedMode,
    requestedMode,
    actor,
    reason,
    now = Date.now(),
}) {
    validateBaseline(baseline);
    resolveClamavUpdateMode(requestedMode, "production");
    assert.equal(expectedRevision, baseline.revision, "mode_revision_conflict");
    assert.equal(expectedMode, baseline.mode, "mode_conflict");
    assert.notEqual(requestedMode, baseline.mode, "mode_transition_no_change");
    identity(actor, "operator_identity_required");
    assert(
        typeof reason === "string" &&
            reason.trim().length >= 8 &&
            reason.length <= 1000,
        "transition_reason_required",
    );
    return {
        format: "nebula-clamav-mode-request-v1",
        requestId: randomUUID(),
        installationId: baseline.installationId,
        baselineSha256: sha256(canonical(baseline)),
        expectedRevision,
        expectedMode,
        requestedMode,
        actor,
        reason,
        requestedAt: new Date(now).toISOString(),
        applied: false,
        blockers: [
            "exclusive-writer-and-processing-drain",
            "exact-digest-startup-proof",
            "crash-safe-activation-and-rollback",
        ],
    };
}
export function statusReport(input) {
    return evaluateClamavFreshness({
        ...input,
        updateMode: resolveClamavUpdateMode(input.updateMode, "production"),
    });
}
export function writeReceipt(directory, receipt) {
    const body = { ...receipt, maintenanceAccepted: false, activated: false };
    const bytes = `${canonical(body)}\n`;
    writeFileSync(path.join(directory, "receipt.json"), bytes, {
        flag: "wx",
        mode: 0o600,
    });
    writeFileSync(
        path.join(directory, "receipt.sha256"),
        `${sha256(bytes)}\n`,
        {
            flag: "wx",
            mode: 0o600,
        },
    );
    return body;
}
export function snapshotSet(
    source,
    destination,
    format = LEGACY_BUNDLE_FORMAT,
) {
    const before = inspectBundleSet(source, format);
    mkdirSync(destination, { mode: 0o700 });
    for (const file of [...before.files, ...(before.detachedSignatures ?? [])])
        copyFileSync(
            path.join(source, file.name),
            path.join(destination, file.name),
            constants.COPYFILE_EXCL,
        );
    assert.deepEqual(
        inspectBundleSet(destination, format),
        before,
        "source_changed_during_snapshot",
    );
    assert.deepEqual(
        inspectBundleSet(source, format),
        before,
        "source_changed_during_snapshot",
    );
    return format === LEGACY_BUNDLE_FORMAT ? before.files : before;
}
