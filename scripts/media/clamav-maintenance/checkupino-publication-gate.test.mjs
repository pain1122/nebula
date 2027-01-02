import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
    checkupinoPublicationGate,
    MAX_DEFINITION_AGE_MS,
} from "./checkupino-publication-gate.mjs";
const NOW = Date.parse("2027-01-02T12:00:00.000Z");
function fixture(t, age) {
    const dir = mkdtempSync(path.join(tmpdir(), "checkupino-publication-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    for (const [name, version] of [
        ["main", 63],
        ["daily", 28229],
        ["bytecode", 339],
    ]) {
        const header =
            "ClamAV-VDB:01 Jan 2027 00-00 +0000:" +
            version +
            ":1:90:" +
            "a".repeat(32) +
            ":synthetic-only:unit:" +
            Math.floor((NOW - age) / 1000);
        writeFileSync(
            path.join(dir, name + ".cvd"),
            Buffer.concat([
                Buffer.from(header.padEnd(512, " ")),
                Buffer.from("synthetic"),
            ]),
        );
        writeFileSync(
            path.join(dir, name + "-" + version + ".cvd.sign"),
            "synthetic-sidecar",
        );
    }
    return dir;
}
const lookup = async () => [
    ["1.4.7:63:28229:" + NOW / 1000 + ":1:90:49192:339"],
];
test("current matching set at 48-hour boundary is observation only", async (t) => {
    const result = await checkupinoPublicationGate(
        fixture(t, MAX_DEFINITION_AGE_MS),
        { lookup, clock: () => NOW },
    );
    assert.equal(result.status, "CHECKUPINO_PUBLICATION_MATCH_ONLY");
    assert.equal(result.integrity, "not_verified");
    assert.equal(result.activated, false);
    assert.equal(result.maintenanceAccepted, false);
});
test("latest advertised set older than 48 hours is blocked even when generic policy passes", async (t) => {
    const result = await checkupinoPublicationGate(
        fixture(t, MAX_DEFINITION_AGE_MS + 1000),
        { lookup, clock: () => NOW },
    );
    assert.equal(result.publicationStatus, "MATCHES_ADVERTISED_CURRENT_SET");
    assert.equal(result.status, "CHECKUPINO_PUBLICATION_HOLD");
    assert.deepEqual(result.blockers, ["CHECKUPINO_48H_FRESHNESS_REQUIRED"]);
});
test("database lag and unknown DNS fail closed", async (t) => {
    const dir = fixture(t, 1000);
    const lag = await checkupinoPublicationGate(dir, {
        clock: () => NOW,
        lookup: async () => [
            ["1.4.7:63:28230:" + NOW / 1000 + ":1:90:49192:339"],
        ],
    });
    assert.equal(lag.status, "CHECKUPINO_PUBLICATION_HOLD");
    let calls = 0;
    const unknown = await checkupinoPublicationGate(dir, {
        clock: () => NOW,
        lookup: async () => {
            calls++;
            throw new Error("offline");
        },
    });
    assert.equal(unknown.status, "CHECKUPINO_PUBLICATION_HOLD");
    assert.equal(calls, 1);
});
