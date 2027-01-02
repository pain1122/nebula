import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { generateKeyPairSync } from "node:crypto";
import {
    appendFileSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
    canonical,
    createManifest,
    DETACHED_BUNDLE_FORMAT,
    inspectBundleSet,
    inspectDatabase,
    inspectSet,
    keyFingerprint,
    readJson,
    sha256,
    signManifest,
    snapshotSet,
    transitionRequest,
    validateNativeSet,
    verifyManifest,
} from "./clamav-maintenance.mjs";
import { executeRequest, main } from "./clamav-maintenance-cli.mjs";
import { downloadReleaseAsset } from "./download-release-asset.mjs";
import {
    CLAMAV_PUBLICATION_RECORD,
    parsePublicationRecord,
    publicationStatus,
} from "./clamav-publication-status.mjs";
import { inspectDetachedCvdSet } from "./clamav-detached-cvd.mjs";

const releasePayload = Buffer.from("synthetic release data");
for (const { name, replies, offsets, passes } of [
    {
        name: "resumes one interrupted Release transfer from the saved bytes",
        replies: [
            [18, 200, releasePayload.subarray(0, 9)],
            [0, 206, releasePayload.subarray(9)],
        ],
        offsets: [0, 9],
        passes: true,
    },
    {
        name: "preserves the partial Release asset after the second interruption",
        replies: [
            [18, 200, releasePayload.subarray(0, 9)],
            [56, 206, releasePayload.subarray(9, 12)],
        ],
        offsets: [0, 9],
        passes: false,
    },
    {
        name: "stops on an HTTP denial without retrying the Release transfer",
        replies: [[22, 403, Buffer.alloc(0)]],
        offsets: [0],
        passes: false,
    },
    {
        name: "stops on a Release asset digest mismatch without a retry",
        replies: [[0, 200, Buffer.alloc(releasePayload.length)]],
        offsets: [0],
        passes: false,
    },
]) {
    test(name, async (t) => {
        const { root } = fixture(t);
        let attempts = 0;
        const receipt = await downloadReleaseAsset(
            {
                assetUrl:
                    "https://api.github.com/repos/example/nebula/releases/assets/123",
                bytes: releasePayload.length,
                sha256: sha256(releasePayload),
                evidenceRoot: root,
            },
            (_executable, args, options) => {
                if (args[0] === "auth")
                    return { status: 0, stdout: "test_token\n" };
                const partial = args[args.indexOf("--output") + 1];
                assert.equal(readFileSync(partial).length, offsets[attempts]);
                assert.equal(args[args.indexOf("--continue-at") + 1], "-");
                assert.equal(args[args.indexOf("--retry") + 1], "0");
                assert(
                    !args.includes("--max-time") &&
                        !Object.hasOwn(options, "timeout"),
                );
                assert(!args.includes("test_token"));
                const [status, http, chunk] = replies[attempts++];
                appendFileSync(partial, chunk);
                return { status, stdout: String(http) };
            },
        );
        assert.equal(attempts, offsets.length);
        assert.deepEqual(
            receipt.attempts.map(({ offset }) => offset),
            offsets,
        );
        assert.equal(receipt.exit, passes ? 0 : 1);
        assert.deepEqual(
            readFileSync(receipt.file),
            Buffer.concat(replies.map((reply) => reply[2])),
        );
        const log = readFileSync(
            path.join(receipt.evidence, "receipt.json"),
            "utf8",
        );
        assert(!log.includes("test_token"));
        assert.equal(
            existsSync(path.join(receipt.evidence, "asset.bin")),
            passes,
        );
    });
}

const NOW = Date.parse("2026-11-10T12:00:00.000Z");
const BUILT = Date.parse("2026-11-09T12:00:00.000Z");
function fixture(t, extension = "cvd") {
    const root = mkdtempSync(path.join(tmpdir(), "nebula-clamav-unit-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const definitions = path.join(root, "definitions");
    mkdirSync(definitions);
    for (const [name, version] of [
        ["main", 100],
        ["daily", 28179],
        ["bytecode", 300],
    ]) {
        const header = `ClamAV-VDB:09 Nov 2026 12-00 +0000:${version}:10:90:${"a".repeat(32)}:synthetic-not-authentic:unit:${BUILT / 1000}`;
        writeFileSync(
            path.join(definitions, `${name}.${extension}`),
            Buffer.concat([
                Buffer.from(header.padEnd(512, " ")),
                Buffer.from("synthetic-test-content"),
            ]),
        );
    }
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const privatePem = privateKey.export({ type: "pkcs8", format: "pem" });
    const publicPem = publicKey.export({ type: "spki", format: "pem" });
    const manifest = createManifest({
        directory: definitions,
        exporterId: "connected-acquirer",
        sequence: 5,
        acquiredAt: "2026-11-10T11:00:00.000Z",
        acquisitionReceiptSha256: "a".repeat(64),
        now: NOW,
    });
    const baseline = {
        format: "nebula-clamav-baseline-v1",
        installationId: "customer-one",
        mode: "offline",
        revision: 3,
        exporterId: "connected-acquirer",
        exporterSequence: 4,
        lastExportedAt: "2026-11-09T12:00:00.000Z",
        versions: { main: 99, daily: 28178, bytecode: 299 },
        acceptedBundleIds: [],
    };
    const verifyInput = () => ({
        manifest,
        signature: signManifest(manifest, privatePem),
        publicKey: publicPem,
        pinnedKeySha256: keyFingerprint(publicPem),
        expectedExporterId: "connected-acquirer",
        installationId: "customer-one",
        updateMode: "offline",
        baseline,
        files: inspectSet(definitions),
        now: NOW,
    });
    return {
        root,
        definitions,
        privatePem,
        publicPem,
        manifest,
        baseline,
        verifyInput,
    };
}
for (const extension of ["cvd", "cld"])
    test(`signed ${extension} envelope authenticates exact hashes and metadata without advancing installed state`, (t) => {
        const f = fixture(t, extension);
        const before = canonical(f.baseline);
        const result = verifyManifest(f.verifyInput());
        assert.equal(result.replayCheckedAgainstBaseline, true);
        assert.equal(result.acceptedStateAdvanced, false);
        assert.equal(result.activated, false);
        assert.equal(canonical(f.baseline), before);
    });
for (const [label, mutate, message] of [
    [
        "downgrade",
        (f) => {
            f.baseline.versions.daily = 28180;
        },
        /downgrade/,
    ],
    [
        "sequence replay",
        (f) => {
            f.baseline.exporterSequence = 5;
        },
        /replay/,
    ],
    [
        "bundle replay",
        (f) => {
            f.baseline.acceptedBundleIds.push(f.manifest.bundleId);
        },
        /replay/,
    ],
    [
        "timestamp replay",
        (f) => {
            f.baseline.lastExportedAt = f.manifest.exportedAt;
        },
        /replay/,
    ],
    [
        "stale daily",
        (f) => {
            f.manifest.files.find((x) => x.name.startsWith("daily")).builtAt =
                "2026-11-03T12:00:00.000Z";
        },
        /stale/,
    ],
    [
        "future export",
        (f) => {
            f.manifest.exportedAt = "2026-11-10T12:00:01.000Z";
        },
        /future/,
    ],
    [
        "future database",
        (f) => {
            f.manifest.files[0].builtAt = "2026-11-11T12:00:00.000Z";
        },
        /newer_than_acquisition/,
    ],
    [
        "unsupported engine",
        (f) => {
            f.manifest.engine = "1.5.0";
        },
        /engine_mismatch/,
    ],
    [
        "wrong installation",
        (f) => {
            f.baseline.installationId = "different";
        },
        /installation_mismatch/,
    ],
    [
        "mode drift",
        (f) => {
            f.baseline.mode = "automatic";
        },
        /mode_transition_required/,
    ],
    [
        "path traversal",
        (f) => {
            f.manifest.files[0].name = "../main.cvd";
        },
        /name_invalid/,
    ],
    [
        "duplicate database",
        (f) => {
            f.manifest.files[1] = f.manifest.files[0];
        },
        /duplicate_or_missing/,
    ],
    [
        "unknown fields",
        (f) => {
            f.manifest.downloadUrl = "not-supported";
        },
        /manifest_fields/,
    ],
])
    test(`candidate rejects ${label}`, (t) => {
        const f = fixture(t);
        mutate(f);
        assert.throws(() => verifyManifest(f.verifyInput()), message);
    });

test("manifest rejects wrong trust pin, altered signature and database bytes", (t) => {
    const f = fixture(t);
    assert.throws(
        () =>
            verifyManifest({
                ...f.verifyInput(),
                pinnedKeySha256: "b".repeat(64),
            }),
        /fingerprint/,
    );
    assert.throws(
        () =>
            verifyManifest({ ...f.verifyInput(), signature: Buffer.alloc(64) }),
        /signature_invalid/,
    );
    writeFileSync(
        path.join(f.definitions, "daily.cvd"),
        Buffer.concat([
            readFileSync(path.join(f.definitions, "daily.cvd")),
            Buffer.from("tamper"),
        ]),
    );
    assert.throws(() => verifyManifest(f.verifyInput()), /bytes_or_metadata/);
});

test("automatic deployments can validate an offline candidate without switching mode or acquiring a manual schedule", (t) => {
    const f = fixture(t);
    f.baseline.mode = "automatic";
    const result = verifyManifest({
        ...f.verifyInput(),
        updateMode: "automatic",
    });
    assert.equal(result.configuredMode, "automatic");
    assert.equal(result.freshness.offlineMaintenance, null);
    assert.equal(result.activated, false);
    assert.equal(f.baseline.mode, "automatic");
});
test("incomplete, ambiguous, custom, malformed and symlink sets fail closed", (t) => {
    const f = fixture(t);
    writeFileSync(
        path.join(f.definitions, "freshclam.dat"),
        "do not export cooldown",
    );
    assert.throws(() => inspectSet(f.definitions), /complete_set/);
    rmSync(path.join(f.definitions, "freshclam.dat"));
    const daily = path.join(f.definitions, "daily.cvd");
    rmSync(daily);
    assert.throws(() => inspectSet(f.definitions), /complete_set/);
    writeFileSync(daily, "bad");
    assert.throws(() => inspectDatabase(daily), /file_invalid/);
    rmSync(daily);
    // Directory junctions work without symlink privilege on Windows.
    const linked = path.join(f.root, "linked");
    symlinkSync(f.definitions, linked, "junction");
    assert.throws(() => inspectSet(linked), /directory_invalid/);
});
test("owned snapshot preserves exact bytes and refuses existing destination", (t) => {
    const f = fixture(t);
    const copy = path.join(f.root, "copy");
    assert.deepEqual(snapshotSet(f.definitions, copy), inspectSet(copy));
    assert.throws(() => snapshotSet(f.definitions, copy), /EEXIST/);
});

test("canonical manifest check compares original UTF8 bytes instead of repaired decoded text", (t) => {
    const f = fixture(t);
    const file = path.join(f.root, "encoding.json");
    writeFileSync(
        file,
        Buffer.concat([
            Buffer.from('{"value":"'),
            Buffer.from([255]),
            Buffer.from('"}'),
        ]),
    );
    assert.throws(() => readJson(file, true), /noncanonical/);
});
function nativeRunner(files, overrides = {}) {
    const calls = [];
    return {
        calls,
        run(executable, args, options) {
            calls.push({ executable, args, options });
            if (overrides.run)
                return overrides.run(executable, args, options, calls.length);
            let stdout;
            let status = 0;
            if (args[0] === "--version") stdout = "ClamAV 1.4.6";
            else if (args[0].startsWith("--info=")) {
                const file = files.find((x) => args[0].endsWith(x.name));
                stdout = `Version: ${file.version}\nSignatures: ${file.signatures}\nFunctionality level: ${file.functionalityLevel}\nVerification OK.\n`;
            } else {
                status = options.input.length === 68 ? 1 : 0;
                stdout = status
                    ? "stdin: Eicar-Signature FOUND\n"
                    : "stdin: OK\n";
            }
            return { status, stdout, stderr: "", ...overrides.result };
        },
    };
}
for (const extension of ["cvd", "cld"])
    test(`native ${extension} adapter verifies each signed container and official-only complete-set controls`, (t) => {
        const f = fixture(t, extension);
        const runner = nativeRunner(inspectSet(f.definitions));
        const result = validateNativeSet({
            directory: f.definitions,
            sigtool: path.join(f.root, "sigtool"),
            clamscan: path.join(f.root, "clamscan"),
            run: runner.run,
        });
        assert.equal(result.perDatabaseVerified, true);
        assert.equal(result.daemonLoaded, false);
        assert.equal(runner.calls.length, 7);
        assert(runner.calls[5].args.includes("--official-db-only=yes"));
        assert.equal(
            runner.calls[6].options.input.toString(),
            "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*",
        );
        assert(
            runner.calls.every(
                (call) =>
                    call.options.shell === false &&
                    !Object.hasOwn(call.options, "timeout"),
            ),
        );
    });
test("native adapter preserves an explicitly requested tool deadline", (t) => {
    const f = fixture(t);
    const runner = nativeRunner(inspectSet(f.definitions));
    validateNativeSet({
        directory: f.definitions,
        sigtool: path.join(f.root, "sigtool"),
        clamscan: path.join(f.root, "clamscan"),
        timeoutMs: 120000,
        run: runner.run,
    });
    assert(runner.calls.every((call) => call.options.timeout === 120000));
});
for (const [label, result] of [
    [
        "timeout",
        { status: null, error: new Error("ETIMEDOUT"), signal: "SIGKILL" },
    ],
    ["verification failure", { status: 1 }],
    [
        "unsupported functionality warning despite exit0",
        { stderr: "WARNING: unsupported functionality" },
    ],
    [
        "outdated engine warning despite exit0",
        { stderr: "WARNING: outdated engine" },
    ],
])
    test(`native adapter stops on ${label} and retains first command receipt`, (t) => {
        const f = fixture(t);
        const runner = nativeRunner(inspectSet(f.definitions), { result });
        assert.throws(
            () =>
                validateNativeSet({
                    directory: f.definitions,
                    sigtool: path.join(f.root, "sigtool"),
                    clamscan: path.join(f.root, "clamscan"),
                    run: runner.run,
                }),
            (error) =>
                error.message === "native_validation_failed" &&
                error.commands.length === 1,
        );
    });
test("native zero without Verification OK does not establish integrity", (t) => {
    const f = fixture(t);
    const run = (_exe, args) => ({
        status: 0,
        stdout: args[0] === "--version" ? "ClamAV 1.4.6" : "nothing verified",
        stderr: "",
    });
    assert.throws(
        () =>
            validateNativeSet({
                directory: f.definitions,
                sigtool: path.join(f.root, "sigtool"),
                clamscan: path.join(f.root, "clamscan"),
                run,
            }),
        /verification_marker/,
    );
});

test("native diagnostic parsing does not reject a valid path containing error or warning", (t) => {
    const f = fixture(t);
    const runner = nativeRunner(inspectSet(f.definitions));
    const run = (...args) => {
        const result = runner.run(...args);
        return args[1][0].startsWith("--info=")
            ? {
                  ...result,
                  stdout: `File: /tmp/error-warning-recovery/daily.cvd\n${result.stdout}`,
              }
            : result;
    };
    assert.equal(
        validateNativeSet({
            directory: f.definitions,
            sigtool: path.join(f.root, "sigtool"),
            clamscan: path.join(f.root, "clamscan"),
            run,
        }).benign,
        true,
    );
});
test("mode change is compare-and-set audited intent, never application", (t) => {
    const f = fixture(t);
    const input = {
        baseline: f.baseline,
        expectedRevision: 3,
        expectedMode: "offline",
        requestedMode: "automatic",
        actor: "Salar",
        reason: "Connected deployment approval",
        now: NOW,
    };
    const result = transitionRequest(input);
    assert.equal(result.applied, false);
    assert.equal(result.installationId, "customer-one");
    assert.equal(result.baselineSha256, sha256(canonical(f.baseline)));
    assert.throws(
        () => transitionRequest({ ...input, expectedRevision: 2 }),
        /revision_conflict/,
    );
    assert.throws(
        () => transitionRequest({ ...input, expectedMode: "automatic" }),
        /mode_conflict/,
    );
    assert.throws(
        () => transitionRequest({ ...input, reason: "" }),
        /reason_required/,
    );
});
test("CLI producer-transfer-consumer round trip preserves baseline and secrets; candidate receipt only", (t) => {
    const f = fixture(t);
    const put = (name, value) => {
        const file = path.join(f.root, name);
        writeFileSync(
            file,
            typeof value === "string" ? value : JSON.stringify(value),
        );
        return file;
    };
    const acquisitionReceipt = put("acquisition.json", {
        format: "nebula-freshclam-acquisition-v1",
        engine: "1.4.6",
        exporterId: "connected-acquirer",
        completedAt: "2026-11-10T11:00:00.000Z",
        exitCode: 0,
        officialFreshClam: true,
        cooldownSkipped: false,
        updaterStopped: true,
    });
    const privateKey = put("signing-key.pem", f.privatePem);
    const publicKey = put("public-key.pem", f.publicPem);
    const baseline = put("baseline.json", f.baseline);
    const trust = put("trust.json", {
        format: "nebula-clamav-trust-v1",
        installationId: "customer-one",
        publicKey,
        keySha256: keyFingerprint(f.publicPem),
        exporterId: "connected-acquirer",
    });
    const deps = {
        now: NOW,
        native: ({ directory }) => ({
            syntheticOrchestrationOnly: true,
            files: inspectSet(directory),
        }),
    };
    const request = put("export.json", {
        actor: "Salar",
        definitions: f.definitions,
        exporterId: "connected-acquirer",
        sequence: 5,
        acquisitionReceipt,
        privateKey,
    });
    const exported = main(["export", request, f.root], deps);
    assert.equal(exported.exitCode, 0);
    const bundle = path.join(exported.evidence, "bundle");
    assert.deepEqual(readdirSync(bundle).sort(), [
        "definitions",
        "manifest.json",
        "manifest.sig",
    ]);
    const importedRequest = put("verify.json", {
        actor: "Salar",
        installationId: "customer-one",
        updateMode: "offline",
        bundle,
        baseline,
        trust,
    });
    const accepted = main(["verify", importedRequest, f.root], deps);
    assert.equal(accepted.exitCode, 0);
    assert.equal(accepted.maintenanceAccepted, false);
    const receipt = readFileSync(path.join(accepted.evidence, "receipt.json"));
    assert.equal(
        sha256(receipt),
        readFileSync(
            path.join(accepted.evidence, "receipt.sha256"),
            "utf8",
        ).trim(),
    );
    assert(!receipt.includes(Buffer.from("PRIVATE KEY")));
    assert.equal(readFileSync(baseline, "utf8"), JSON.stringify(f.baseline));
    const bundledTrust = path.join(bundle, "trust.json");
    writeFileSync(bundledTrust, readFileSync(trust));
    const untrustedRequest = put("untrusted.json", {
        actor: "Salar",
        installationId: "customer-one",
        bundle,
        baseline,
        trust: bundledTrust,
    });
    const untrusted = main(["verify", untrustedRequest, f.root], deps);
    assert.equal(untrusted.exitCode, 1);
    assert.match(untrusted.error, /trust_material_inside_bundle/);
    rmSync(bundledTrust);
    // Harmless JSON re-encoding is rejected because this envelope signs exact canonical bytes.
    writeFileSync(
        path.join(bundle, "manifest.json"),
        JSON.stringify(
            JSON.parse(readFileSync(path.join(bundle, "manifest.json"))),
            null,
            2,
        ),
    );
    const failed = main(["verify", importedRequest, f.root], deps);
    assert.equal(failed.exitCode, 1);
    assert.match(failed.error, /noncanonical/);
    assert(existsSync(path.join(failed.evidence, "receipt.json")));
    const failureReceipt = JSON.parse(
        readFileSync(path.join(failed.evidence, "receipt.json")),
    );
    assert.equal(failureReceipt.actor, "Salar");
    assert.equal(
        failureReceipt.requestSha256,
        sha256(canonical(JSON.parse(readFileSync(importedRequest)))),
    );
    assert(!existsSync(path.join(failed.evidence, "candidate")));
});
test("CLI exporter refuses cooldown-skipped acquisition without invoking native validation", (t) => {
    const f = fixture(t);
    const receipt = path.join(f.root, "skipped.json");
    writeFileSync(
        receipt,
        JSON.stringify({
            format: "nebula-freshclam-acquisition-v1",
            engine: "1.4.6",
            exporterId: "acquirer",
            exitCode: 0,
            officialFreshClam: true,
            cooldownSkipped: true,
        }),
    );
    assert.throws(
        () =>
            executeRequest(
                "export",
                {
                    actor: "Salar",
                    exporterId: "acquirer",
                    acquisitionReceipt: receipt,
                },
                f.root,
                { native: () => assert.fail("must not run") },
            ),
        /acquisition_skipped/,
    );
});

for (const mode of ["automatic", "offline"])
    test(`CLI ${mode} status requires accepted mode and exposes age without acceptance`, (t) => {
        const f = fixture(t);
        f.baseline.mode = mode;
        const baseline = path.join(f.root, "baseline.json");
        writeFileSync(baseline, JSON.stringify(f.baseline));
        const request = {
            actor: "Salar",
            baseline,
            installationId: "customer-one",
            updateMode: mode,
            dailyBuiltAt: "2026-11-03T12:00:00.000Z",
        };
        const report = executeRequest("status", request, f.root, { now: NOW });
        assert.equal(report.status, "OBSERVATION_ONLY");
        assert.equal(report.freshness.status, "stale");
        assert.equal(report.integrity, "not_verified");
        assert.equal(
            report.freshness.offlineMaintenance === null,
            mode === "automatic",
        );
        assert.throws(
            () =>
                executeRequest(
                    "status",
                    {
                        ...request,
                        updateMode:
                            mode === "automatic" ? "offline" : "automatic",
                    },
                    f.root,
                    { now: NOW },
                ),
            /mode_transition_required/,
        );
    });

test("native zero with changed metadata retains commands and stops before engine load", (t) => {
    const f = fixture(t);
    const files = inspectSet(f.definitions);
    files[0].version += 1;
    const runner = nativeRunner(files);
    assert.throws(
        () =>
            validateNativeSet({
                directory: f.definitions,
                sigtool: path.join(f.root, "sigtool"),
                clamscan: path.join(f.root, "clamscan"),
                run: runner.run,
            }),
        (error) =>
            error.message === "native_header_metadata_mismatch" &&
            error.commands.length === 3,
    );
});

test("complete-set native controls reject a missed EICAR and candidate mutation", (t) => {
    const f = fixture(t);
    const runner = nativeRunner(inspectSet(f.definitions));
    const input = {
        directory: f.definitions,
        sigtool: path.join(f.root, "sigtool"),
        clamscan: path.join(f.root, "clamscan"),
    };
    const missed = (...args) => {
        const result = runner.run(...args);
        return args[1][0].startsWith("--database=")
            ? { ...result, status: 0, stdout: "stdin: OK\n" }
            : result;
    };
    assert.throws(
        () => validateNativeSet({ ...input, run: missed }),
        /native_validation_failed/,
    );
    const mutated = (...args) => {
        const result = runner.run(...args);
        if (result.status === 1) {
            const file = path.join(f.definitions, "daily.cvd");
            writeFileSync(
                file,
                Buffer.concat([readFileSync(file), Buffer.from("mutation")]),
            );
        }
        return result;
    };
    assert.throws(
        () => validateNativeSet({ ...input, run: mutated }),
        /candidate_changed/,
    );
});

const publicationNow = Date.parse("2027-01-02T11:34:00.000Z");
const officialRecord = "1.4.7:63:28229:1798887600:1:90:49192:339";
test("parses official publication record, including segmented TXT fields", () => {
    const result = parsePublicationRecord(
        [["1.4.7:63:28229:", "1798887600:1:90:49192:339"]],
        publicationNow,
    );
    assert.deepEqual(result.versions, {
        main: 63,
        daily: 28229,
        bytecode: 339,
    });
    assert.equal(result.advertisedEngine, "1.4.7");
    assert.equal(result.publishedAt, "2027-01-02T11:00:00.000Z");
});
for (const [label, records, now] of [
    ["missing", [], publicationNow],
    ["multiple", [[officialRecord], [officialRecord]], publicationNow],
    ["extra field", [[officialRecord + ":1"]], publicationNow],
    ["future", [[officialRecord]], Date.parse("2027-01-02T10:59:59.999Z")],
    [
        "three-hour stale boundary",
        [[officialRecord]],
        Date.parse("2027-01-02T14:00:00.000Z"),
    ],
    [
        "noncanonical versions",
        [["1.4.7:63:28e3:1798887600:1:90:49192:339"]],
        publicationNow,
    ],
    [
        "unsafe integer",
        [["1.4.7:63:9007199254740992:1798887600:1:90:49192:339"]],
        publicationNow,
    ],
    [
        "zero required database version",
        [["1.4.7:63:0:1798887600:1:90:49192:339"]],
        publicationNow,
    ],
]) {
    test("rejects " + label + " publication evidence", () => {
        assert.throws(
            () => parsePublicationRecord(records, now),
            /publication_/,
        );
    });
}
for (const [label, versions, expected] of [
    [
        "exact",
        "1.4.7:100:28179:" + NOW / 1000 + ":1:90:49192:300",
        "MATCHES_ADVERTISED_CURRENT_SET",
    ],
    [
        "behind",
        "1.4.7:100:28184:" + NOW / 1000 + ":1:90:49192:300",
        "PUBLICATION_MISMATCH",
    ],
    [
        "ahead",
        "1.4.7:100:28178:" + NOW / 1000 + ":1:90:49192:300",
        "PUBLICATION_MISMATCH",
    ],
    [
        "bytecode mismatch",
        "1.4.7:100:28179:" + NOW / 1000 + ":1:90:49192:301",
        "PUBLICATION_MISMATCH",
    ],
]) {
    test(
        "publication preflight " +
            label +
            " compares inspected files without activation",
        async (t) => {
            const f = fixture(t);
            let attempts = 0;
            const before = canonical(inspectSet(f.definitions));
            const status = await publicationStatus(f.definitions, {
                lookup: async (name) => {
                    attempts++;
                    assert.equal(name, CLAMAV_PUBLICATION_RECORD);
                    return [[versions]];
                },
                clock: () => NOW,
            });
            assert.equal(attempts, 1);
            assert.equal(status.status, expected);
            assert.equal(status.integrity, "not_verified");
            assert.equal(status.activated, false);
            assert.equal(status.maintenanceAccepted, false);
            assert.equal(canonical(inspectSet(f.definitions)), before);
            if (label === "behind") assert.equal(status.lag.daily, 5);
        },
    );
}
test("publication preflight fails closed when lookup fails and does not retry", async (t) => {
    const f = fixture(t);
    let attempts = 0;
    const status = await publicationStatus(f.definitions, {
        lookup: async () => {
            attempts++;
            throw new Error("DNS unavailable");
        },
        clock: () => NOW,
    });
    assert.equal(attempts, 1);
    assert.equal(status.status, "PUBLICATION_UNKNOWN");
    assert.equal(status.maintenanceAccepted, false);
});
test("latest advertised version does not excuse seven-day stale definitions", async (t) => {
    const f = fixture(t);
    const now = Date.parse("2026-11-17T12:00:00.000Z");
    const record = "1.4.7:100:28179:" + now / 1000 + ":1:90:49192:300";
    const status = await publicationStatus(f.definitions, {
        lookup: async () => [[record]],
        clock: () => now,
    });
    assert.equal(status.freshness.status, "stale");
    assert.equal(status.status, "PUBLICATION_MISMATCH");
});

test("publication preflight rejects a candidate mutated during the DNS lookup", async (t) => {
    const f = fixture(t);
    const record = "1.4.7:100:28179:" + NOW / 1000 + ":1:90:49192:300";
    await assert.rejects(
        publicationStatus(f.definitions, {
            lookup: async () => {
                appendFileSync(
                    path.join(f.definitions, "daily.cvd"),
                    "changed",
                );
                return [[record]];
            },
            clock: () => NOW,
        }),
        /publication_candidate_changed/,
    );
});

function detachedFixture(t) {
    const f = fixture(t);
    for (const database of inspectSet(f.definitions)) {
        const sidecar = database.name.replace(
            ".cvd",
            "-" + database.version + ".cvd.sign",
        );
        writeFileSync(
            path.join(f.definitions, sidecar),
            "synthetic-detached-signature",
        );
    }
    return f;
}
test("detached CVD candidate requires all three version-bound sidecars and binds their hashes", (t) => {
    const f = detachedFixture(t);
    const result = inspectDetachedCvdSet(f.definitions);
    assert.equal(result.files.length, 3);
    assert.deepEqual(
        result.detachedSignatures.map((x) => x.name),
        ["bytecode-300.cvd.sign", "daily-28179.cvd.sign", "main-100.cvd.sign"],
    );
    for (const sidecar of result.detachedSignatures) {
        assert.equal(
            sidecar.sha256,
            sha256(readFileSync(path.join(f.definitions, sidecar.name))),
        );
    }
    assert.throws(
        () => inspectSet(f.definitions),
        /database_complete_set_required/,
    );
});
for (const [label, change, expected] of [
    [
        "missing sidecar",
        (f) => rmSync(path.join(f.definitions, "daily-28179.cvd.sign")),
        /detached_cvd_complete_set_required/,
    ],
    [
        "wrong-version sidecar",
        (f) => {
            rmSync(path.join(f.definitions, "daily-28179.cvd.sign"));
            writeFileSync(
                path.join(f.definitions, "daily-28178.cvd.sign"),
                "synthetic",
            );
        },
        /detached_cvd_file_set_or_version_mismatch/,
    ],
    [
        "extra file",
        (f) =>
            writeFileSync(
                path.join(f.definitions, "freshclam.dat"),
                "synthetic",
            ),
        /detached_cvd_complete_set_required/,
    ],
    [
        "empty sidecar",
        (f) =>
            writeFileSync(path.join(f.definitions, "daily-28179.cvd.sign"), ""),
        /detached_signature_file_invalid/,
    ],
    [
        "oversized sidecar",
        (f) =>
            writeFileSync(
                path.join(f.definitions, "daily-28179.cvd.sign"),
                Buffer.alloc(1024 * 1024 + 1),
            ),
        /detached_signature_file_invalid/,
    ],
]) {
    test("detached CVD layout refuses " + label, (t) => {
        const f = detachedFixture(t);
        change(f);
        assert.throws(() => inspectDetachedCvdSet(f.definitions), expected);
    });
}
test("detached publication comparison retains exact six-file metadata and no integrity claim", async (t) => {
    const f = detachedFixture(t);
    const status = await publicationStatus(f.definitions, {
        layout: "detached-cvd",
        lookup: async () => [
            ["1.4.7:100:28179:" + NOW / 1000 + ":1:90:49192:300"],
        ],
        clock: () => NOW,
    });
    assert.equal(status.status, "MATCHES_ADVERTISED_CURRENT_SET");
    assert.equal(status.layout, "detached-cvd");
    assert.equal(status.files.length, 3);
    assert.equal(status.detachedSignatures.length, 3);
    assert.equal(status.integrity, "not_verified");
    assert.equal(status.maintenanceAccepted, false);
});
test("detached publication comparison rejects changed sidecar during DNS check", async (t) => {
    const f = detachedFixture(t);
    await assert.rejects(
        publicationStatus(f.definitions, {
            layout: "detached-cvd",
            lookup: async () => {
                appendFileSync(
                    path.join(f.definitions, "daily-28179.cvd.sign"),
                    "changed",
                );
                return [["1.4.7:100:28179:" + NOW / 1000 + ":1:90:49192:300"]];
            },
            clock: () => NOW,
        }),
        /publication_candidate_changed/,
    );
});
test("detached CVD policy never silently falls back to legacy layout", async (t) => {
    const f = fixture(t);
    await assert.rejects(
        publicationStatus(f.definitions, {
            layout: "detached-cvd",
            lookup: async () => {
                throw new Error("must not lookup invalid set");
            },
            clock: () => NOW,
        }),
        /detached_cvd_complete_set_required/,
    );
    await assert.rejects(
        publicationStatus(f.definitions, { layout: "auto" }),
        /publication_layout_invalid/,
    );
});

function detachedV2(t) {
    const f = detachedFixture(t);
    const manifest = createManifest({
        directory: f.definitions,
        format: DETACHED_BUNDLE_FORMAT,
        exporterId: f.manifest.exporterId,
        sequence: f.manifest.sequence,
        acquiredAt: f.manifest.acquiredAt,
        acquisitionReceiptSha256: f.manifest.acquisitionReceiptSha256,
        now: NOW,
    });
    const input = () => ({
        manifest,
        signature: signManifest(manifest, f.privatePem),
        publicKey: f.publicPem,
        pinnedKeySha256: keyFingerprint(f.publicPem),
        expectedExporterId: f.baseline.exporterId,
        installationId: f.baseline.installationId,
        updateMode: "offline",
        baseline: f.baseline,
        ...inspectBundleSet(f.definitions, DETACHED_BUNDLE_FORMAT),
        expectedFormat: DETACHED_BUNDLE_FORMAT,
        now: NOW,
    });
    return { ...f, manifest, input };
}
test("v2 signed envelope binds six files and does not advance baseline", (t) => {
    const f = detachedV2(t);
    const before = canonical(f.baseline);
    const result = verifyManifest(f.input());
    assert.equal(result.activated, false);
    assert.equal(result.acceptedStateAdvanced, false);
    assert.equal(canonical(f.baseline), before);
    assert.equal(f.manifest.engine, "1.5.5");
    assert.equal(f.manifest.detachedSignatures.length, 3);
    const copy = path.join(f.root, "copy-v2");
    assert.deepEqual(
        snapshotSet(f.definitions, copy, DETACHED_BUNDLE_FORMAT),
        inspectDetachedCvdSet(copy),
    );
    assert.throws(
        () => snapshotSet(f.definitions, copy, DETACHED_BUNDLE_FORMAT),
        /EEXIST/,
    );
});
test("v2 verifier refuses format confusion, tampered sidecars, replay and downgrade", (t) => {
    const f = detachedV2(t);
    const original = f.input();
    assert.throws(
        () =>
            verifyManifest({
                ...original,
                expectedFormat: "nebula-clamav-bundle-v1",
            }),
        /manifest_fields|format_mismatch/,
    );
    assert.throws(
        () =>
            verifyManifest({
                ...original,
                baseline: { ...f.baseline, exporterSequence: 5 },
            }),
        /bundle_replay/,
    );
    assert.throws(
        () =>
            verifyManifest({
                ...original,
                baseline: {
                    ...f.baseline,
                    versions: { ...f.baseline.versions, daily: 28180 },
                },
            }),
        /database_downgrade/,
    );
    appendFileSync(
        path.join(f.definitions, "daily-28179.cvd.sign"),
        "tampered",
    );
    assert.throws(
        () => verifyManifest(f.input()),
        /detached_signature_bytes_or_metadata_mismatch/,
    );
});
test("v2 requires exact signed sidecar metadata even with valid exporter signature", (t) => {
    const f = detachedV2(t);
    const manifest = structuredClone(f.manifest);
    manifest.detachedSignatures[1].version--;
    assert.throws(
        () =>
            verifyManifest({
                ...f.input(),
                manifest,
                signature: signManifest(manifest, f.privatePem),
            }),
        /sidecar_version_mismatch/,
    );
});
test("v2 native adapter requires patched engine and every explicit detached verification", (t) => {
    const f = detachedV2(t);
    const set = inspectDetachedCvdSet(f.definitions);
    const runner = nativeRunner(set.files);
    const args = {
        directory: f.definitions,
        sigtool: path.join(f.root, "sigtool"),
        clamscan: path.join(f.root, "clamscan"),
        format: DETACHED_BUNDLE_FORMAT,
    };
    const run = (exe, argv, opts) => {
        if (argv[0] === "--version")
            return { status: 0, stdout: "ClamAV 1.5.5/28179/test" };
        if (argv[0] === "--verify") {
            const name = path.basename(argv[1]);
            const sidecar = set.detachedSignatures.find(
                (s) => s.database === name,
            );
            return {
                status: 0,
                stdout:
                    "verify: Successfully verified file '" +
                    name +
                    "' with signature './" +
                    sidecar.name +
                    "', signed by 'ClamAV_datafiles_release'\n",
            };
        }
        return runner.run(exe, argv, opts);
    };
    assert.equal(
        validateNativeSet({ ...args, run }).detachedSignaturesVerified,
        true,
    );
    assert.throws(
        () => validateNativeSet({ ...args, run: runner.run }),
        /native_engine_mismatch/,
    );
    assert.throws(
        () =>
            validateNativeSet({
                ...args,
                run: (exe, argv, opts) =>
                    argv[0] === "--verify"
                        ? { status: 0, stdout: "nothing verified" }
                        : run(exe, argv, opts),
            }),
        /native_detached_verification_marker_missing/,
    );
    assert.throws(
        () =>
            validateNativeSet({
                ...args,
                run: (exe, argv, opts) => {
                    const result = run(exe, argv, opts);
                    if (argv[0] === "--verify")
                        appendFileSync(
                            path.join(f.definitions, "daily-28179.cvd.sign"),
                            "changed",
                        );
                    return result;
                },
            }),
        /candidate_changed_during_native_validation/,
    );
});
test("v2 CLI round trip requires independent format pin and exact acquisition bytes", (t) => {
    const f = detachedV2(t);
    const put = (name, value) => {
        const file = path.join(f.root, name);
        writeFileSync(
            file,
            typeof value === "string" ? value : JSON.stringify(value),
        );
        return file;
    };
    const receipt = {
        format: "nebula-freshclam-acquisition-v2",
        engine: "1.5.5",
        exporterId: f.baseline.exporterId,
        completedAt: f.manifest.acquiredAt,
        exitCode: 0,
        officialFreshClam: true,
        cooldownSkipped: false,
        updaterStopped: true,
        definitionSet: inspectDetachedCvdSet(f.definitions),
    };
    const acquisitionReceipt = put("acquisition.json", receipt);
    const privateKey = put("private.pem", f.privatePem);
    const publicKey = put("public.pem", f.publicPem);
    const baseline = put("baseline.json", f.baseline);
    const trustData = {
        format: "nebula-clamav-trust-v1",
        installationId: f.baseline.installationId,
        publicKey,
        keySha256: keyFingerprint(f.publicPem),
        exporterId: f.baseline.exporterId,
        bundleFormat: DETACHED_BUNDLE_FORMAT,
    };
    const trust = put("trust.json", trustData);
    let nativeCalls = 0;
    const deps = {
        now: NOW,
        native: ({ directory, format }) => {
            assert.equal(format, DETACHED_BUNDLE_FORMAT);
            nativeCalls++;
            return {
                syntheticOrchestrationOnly: true,
                ...inspectDetachedCvdSet(directory),
            };
        },
    };
    const exporter = {
        actor: "Salar",
        definitions: f.definitions,
        exporterId: f.baseline.exporterId,
        sequence: 5,
        acquisitionReceipt,
        privateKey,
        bundleFormat: DETACHED_BUNDLE_FORMAT,
    };
    const req = put("export.json", exporter);
    const out = main(["export", req, f.root], deps);
    assert.equal(out.exitCode, 0);
    const bundle = path.join(out.evidence, "bundle");
    const importer = {
        actor: "Salar",
        installationId: f.baseline.installationId,
        updateMode: "offline",
        bundle,
        baseline,
        trust,
        bundleFormat: DETACHED_BUNDLE_FORMAT,
    };
    const result = main(["verify", put("verify.json", importer), f.root], deps);
    assert.equal(result.exitCode, 0);
    assert.equal(result.maintenanceAccepted, false);
    assert.equal(nativeCalls, 2);
    assert.equal(readFileSync(baseline, "utf8"), JSON.stringify(f.baseline));
    delete trustData.bundleFormat;
    put("trust.json", trustData);
    assert.match(
        main(["verify", put("verify2.json", importer), f.root], deps).error,
        /trusted_bundle_format_mismatch/,
    );
    appendFileSync(path.join(f.definitions, "daily-28179.cvd.sign"), "changed");
    assert.match(
        main(["export", req, f.root], deps).error,
        /acquisition_definition_set_mismatch/,
    );
    assert.equal(nativeCalls, 2);
});
