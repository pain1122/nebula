import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
    closeSync,
    constants,
    fstatSync,
    lstatSync,
    openSync,
    readSync,
    readdirSync,
} from "node:fs";
import path from "node:path";
import { inspectDatabase } from "./clamav-maintenance.mjs";

const DATABASES = ["bytecode", "daily", "main"];
const MAX_SIDECAR_BYTES = 1024 * 1024;
const MAX_TOTAL_DATABASE_BYTES = 2 * 1024 * 1024 * 1024;

function inspectSidecar(directory, database) {
    const name = database.name.replace(
        ".cvd",
        "-" + database.version + ".cvd.sign",
    );
    const file = path.join(directory, name);
    const meta = lstatSync(file);
    assert(
        meta.isFile() &&
            !meta.isSymbolicLink() &&
            meta.size > 0 &&
            meta.size <= MAX_SIDECAR_BYTES,
        "detached_signature_file_invalid",
    );
    const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
        const opened = fstatSync(fd);
        assert(
            opened.isFile() &&
                opened.ino === meta.ino &&
                opened.size === meta.size,
            "detached_signature_changed_before_read",
        );
        const bytes = Buffer.alloc(opened.size);
        const count = readSync(fd, bytes, 0, bytes.length, 0);
        const after = fstatSync(fd);
        assert(
            count === meta.size &&
                after.size === opened.size &&
                after.mtimeMs === opened.mtimeMs &&
                after.ctimeMs === opened.ctimeMs,
            "detached_signature_changed_during_read",
        );
        return {
            name,
            database: database.name,
            version: database.version,
            size: bytes.length,
            sha256: createHash("sha256").update(bytes).digest("hex"),
        };
    } finally {
        closeSync(fd);
    }
}

/** Strict 1.5.x CVD layout only. Header/hash inspection does not authenticate signatures.
 * Legacy CVD/CLD import remains separate; CLD sidecar support needs its own native proof. */
export function inspectDetachedCvdSet(directory) {
    const root = lstatSync(directory);
    assert(
        root.isDirectory() && !root.isSymbolicLink(),
        "database_directory_invalid",
    );
    const names = readdirSync(directory).sort();
    assert.equal(names.length, 6, "detached_cvd_complete_set_required");
    const files = DATABASES.map((name) =>
        inspectDatabase(path.join(directory, name + ".cvd")),
    );
    assert(
        files.reduce((sum, file) => sum + file.size, 0) <=
            MAX_TOTAL_DATABASE_BYTES,
        "database_set_too_large",
    );
    const expected = files
        .flatMap((file) => [
            file.name,
            file.name.replace(".cvd", "-" + file.version + ".cvd.sign"),
        ])
        .sort();
    assert.deepEqual(
        names,
        expected,
        "detached_cvd_file_set_or_version_mismatch",
    );
    const detachedSignatures = files.map((file) =>
        inspectSidecar(directory, file),
    );
    return { files, detachedSignatures };
}
