import fs from "node:fs";
import crypto from "node:crypto";

// phpMyAdmin SELECT-result literals only. Never executes SQL or serialized code.
const MAX_FILE = 128 * 1024 * 1024,
    MAX_ROW = 8 * 1024 * 1024;
const identifier = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

export function* resultRows(text, { table, columns, bare = false }) {
    if (
        !identifier.test(table) ||
        !Array.isArray(columns) ||
        !columns.length ||
        columns.some((c) => !identifier.test(c)) ||
        new Set(columns).size !== columns.length
    )
        throw Error("Invalid expected result projection.");
    let p = text.charCodeAt(0) === 0xfeff ? 1 : 0,
        rows = 0;
    function trivia() {
        for (;;) {
            while (/\s/.test(text[p] ?? "") && p < text.length) p++;
            if (text.startsWith("/*", p)) {
                const end = text.indexOf("*/", p + 2);
                if (end < 0) throw Error("Unclosed SQL comment.");
                p = end + 2;
            } else if (
                text[p] === "#" ||
                (text.startsWith("--", p) && /\s/.test(text[p + 2] ?? ""))
            ) {
                const end = text.indexOf("\n", p);
                p = end < 0 ? text.length : end + 1;
            } else return;
        }
    }
    function token(pattern, message) {
        trivia();
        const match = pattern.exec(text.slice(p, p + 2048));
        if (!match) throw Error(message);
        p += match[0].length;
        return match;
    }
    function name() {
        trivia();
        if (text[p] === "`") {
            p++;
            const m = /^[A-Za-z_][A-Za-z0-9_]{0,63}/.exec(
                text.slice(p, p + 65),
            );
            if (!m) throw Error("Invalid identifier.");
            p += m[0].length;
            if (text[p++] !== "`") throw Error("Invalid quoted identifier.");
            return m[0];
        }
        return token(/^[A-Za-z_][A-Za-z0-9_]{0,63}/, "Invalid identifier.")[0];
    }
    function skipStatement() {
        while (p < text.length) {
            trivia();
            if (text[p] === ";") {
                p++;
                return;
            }
            if (["'", '"', "`"].includes(text[p])) {
                const quote = text[p++];
                let closed = false;
                while (p < text.length) {
                    const c = text[p++];
                    if (c === "\\") {
                        p++;
                        continue;
                    }
                    if (c === quote) {
                        if (text[p] === quote) {
                            p++;
                            continue;
                        }
                        closed = true;
                        break;
                    }
                }
                if (!closed) throw Error("Unclosed ignored SQL literal.");
            } else p++;
        }
        throw Error("Unterminated ignored SQL statement.");
    }
    function value() {
        trivia();
        if (text[p] !== "'") {
            const m = token(
                /^(?:NULL|-?[0-9]+)(?=\s*[,);])/i,
                "SQL expressions are unsupported.",
            )[0];
            if (/^NULL$/i.test(m)) return null;
            const n = Number(m);
            if (!Number.isSafeInteger(n))
                throw Error("Integer exceeds representation bound.");
            return n;
        }
        p++;
        let start = p,
            bytes = 0;
        const pieces = [],
            delimiters = /['\\]/g;
        for (;;) {
            delimiters.lastIndex = p;
            const m = delimiters.exec(text);
            if (!m) throw Error("Unclosed SQL string.");
            const chunk = text.slice(start, m.index);
            bytes += Buffer.byteLength(chunk);
            if (bytes > MAX_ROW) throw Error("SQL value exceeds bound.");
            pieces.push(chunk);
            p = m.index + 1;
            if (m[0] === "\\") {
                const escape = text[p++];
                const decoded = {
                    0: "\0",
                    n: "\n",
                    r: "\r",
                    t: "\t",
                    b: "\b",
                    Z: "\x1a",
                    "\\": "\\",
                    "'": "'",
                    '"': '"',
                }[escape];
                if (decoded === undefined)
                    throw Error(
                        "Unsupported SQL escape; preserve source for inspection.",
                    );
                pieces.push(decoded);
                bytes += Buffer.byteLength(decoded);
            } else if (text[p] === "'") {
                p++;
                pieces.push("'");
                bytes++;
            } else return pieces.join("");
            if (bytes > MAX_ROW) throw Error("SQL value exceeds bound.");
            start = p;
        }
    }
    for (;;) {
        trivia();
        if (p === text.length) break;
        if (text[p] === ";") {
            p++;
            continue;
        }
        const statement = token(
            /^[A-Za-z]+/,
            "Unexpected SQL token.",
        )[0].toUpperCase();
        if (statement !== "INSERT") {
            if (
                ![
                    "SET",
                    "START",
                    "COMMIT",
                    "CREATE",
                    "DROP",
                    "ALTER",
                    "LOCK",
                    "UNLOCK",
                ].includes(statement)
            )
                throw Error("Unsupported SQL statement.");
            skipStatement();
            continue;
        }
        token(/^INTO\b/i, "Only literal INSERT INTO is supported.");
        if (name() !== table) throw Error("Unexpected result table label.");
        trivia();
        let actual;
        if (text[p] === "(") {
            p++;
            actual = [name()];
            trivia();
            while (text[p] === ",") {
                p++;
                actual.push(name());
                trivia();
                if (actual.length > columns.length)
                    throw Error("Unexpected columns.");
            }
            if (text[p++] !== ")" || actual.join("\0") !== columns.join("\0"))
                throw Error("Unexpected result columns.");
        } else if (!bare) throw Error("Explicit result columns required.");
        token(/^VALUES\b/i, "Only literal VALUES is supported.");
        for (;;) {
            trivia();
            const start = p;
            if (text[p++] !== "(") throw Error("Expected result row.");
            const values = [value()];
            trivia();
            while (text[p] === ",") {
                p++;
                values.push(value());
                trivia();
                if (values.length > columns.length)
                    throw Error("Row column count exceeds projection.");
            }
            if (text[p++] !== ")" || values.length !== columns.length)
                throw Error("Invalid result row shape.");
            if (
                p - start > MAX_ROW ||
                Buffer.byteLength(text.slice(start, p)) > MAX_ROW ||
                ++rows > 100000
            )
                throw Error("Row/result exceeds bound.");
            yield Object.fromEntries(columns.map((c, i) => [c, values[i]]));
            trivia();
            if (text[p] === ";") {
                p++;
                break;
            }
            if (text[p++] !== ",") throw Error("Invalid row separator.");
        }
    }
    if (!rows) throw Error("No literal result rows.");
}

function readBytes(file) {
    if (!fs.lstatSync(file).isFile())
        throw Error("Expected regular result export.");
    const fd = fs.openSync(file, "r");
    let raw;
    try {
        const before = fs.fstatSync(fd);
        if (before.size < 1 || before.size > MAX_FILE)
            throw Error("Result file exceeds bound.");
        const buffer = Buffer.alloc(before.size + 1);
        let bytes = 0;
        while (bytes < buffer.length) {
            const n = fs.readSync(
                fd,
                buffer,
                bytes,
                buffer.length - bytes,
                null,
            );
            if (!n) break;
            bytes += n;
        }
        const after = fs.fstatSync(fd);
        if (
            bytes !== before.size ||
            before.size !== after.size ||
            before.mtimeMs !== after.mtimeMs
        )
            throw Error("Result changed during read.");
        raw = buffer.subarray(0, bytes);
    } finally {
        fs.closeSync(fd);
    }
    return raw;
}

export function resultFingerprint(file) {
    const raw = readBytes(file);
    return {
        file,
        bytes: raw.length,
        sha256: crypto.createHash("sha256").update(raw).digest("hex"),
    };
}

export function readResult(file, projection, visit) {
    const raw = readBytes(file);
    const text = new TextDecoder("utf-8", { fatal: true }).decode(raw);
    let count = 0;
    for (const row of resultRows(text, projection)) {
        visit(row);
        count++;
    }
    return {
        file,
        bytes: raw.length,
        sha256: crypto.createHash("sha256").update(raw).digest("hex"),
        rows: count,
    };
}
