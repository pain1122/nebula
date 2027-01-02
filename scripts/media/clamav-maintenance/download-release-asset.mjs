import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
    createReadStream,
    mkdtempSync,
    realpathSync,
    renameSync,
    statSync,
    writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Partial file, timeout, empty reply, send/receive failure, or HTTP/2 stream loss.
const interrupted = new Set([18, 28, 52, 55, 56, 92]);
const executableSuffix = process.platform === "win32" ? ".exe" : "";

async function fileSha256(file) {
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    return hash.digest("hex");
}

export async function downloadReleaseAsset(
    { assetUrl, bytes, sha256, evidenceRoot },
    run = spawnSync,
) {
    const url = new URL(assetUrl);
    assert(
        url.origin === "https://api.github.com" &&
            !url.username &&
            !url.password &&
            !url.search &&
            !url.hash &&
            /^\/repos\/[\w.-]+\/[\w.-]+\/releases\/assets\/[1-9]\d*$/.test(
                url.pathname,
            ),
        "expected a GitHub Release asset API URL",
    );
    assert(
        Number.isSafeInteger(bytes) && bytes > 0 && bytes < 2 ** 31,
        "expected a release asset size below 2 GiB",
    );
    assert(
        /^[a-f0-9]{64}$/.test(sha256),
        "expected a lowercase SHA-256 digest",
    );

    const evidence = mkdtempSync(
        path.join(realpathSync(evidenceRoot), "release-download-"),
    );
    const partial = path.join(evidence, "asset.part");
    writeFileSync(partial, "", { flag: "wx" });
    const receipt = {
        status: "RELEASE_ASSET_REVIEW_REQUIRED",
        exit: 1,
        assetUrl: url.href,
        expectedBytes: bytes,
        expectedSha256: sha256,
        evidence,
        file: partial,
        attempts: [],
    };

    try {
        const options = {
            encoding: "utf8",
            maxBuffer: 64 * 1024,
            windowsHide: true,
        };
        const auth = run(
            `gh${executableSuffix}`,
            ["auth", "token", "--hostname", "github.com"],
            options,
        );
        const token = auth.stdout?.trim();
        assert(
            auth.status === 0 && /^[A-Za-z0-9_]+$/.test(token ?? ""),
            "GitHub authentication failed",
        );

        const transfer = () => {
            const offset = statSync(partial).size;
            const response = run(
                `curl${executableSuffix}`,
                [
                    "-q",
                    "--location",
                    "--proto",
                    "=https",
                    "--proto-redir",
                    "=https",
                    "--retry",
                    "0",
                    "--fail",
                    "--silent",
                    "--show-error",
                    "--header",
                    "@-",
                    "--header",
                    "Accept: application/octet-stream",
                    "--continue-at",
                    "-",
                    "--max-filesize",
                    String(bytes),
                    "--output",
                    partial,
                    "--write-out",
                    "%{http_code}",
                    "--url",
                    url.href,
                ],
                { ...options, input: `Authorization: Bearer ${token}\n` },
            );
            const code = response.stdout?.trim();
            const attempt = {
                offset,
                savedBytes: statSync(partial).size,
                curlExit: response.status,
                httpStatus: /^\d{3}$/.test(code ?? "") ? Number(code) : null,
            };
            receipt.attempts.push(attempt);
            return attempt;
        };

        let attempt = transfer();
        if (
            interrupted.has(attempt.curlExit) &&
            [0, 200, 206].includes(attempt.httpStatus) &&
            attempt.savedBytes < bytes
        ) {
            attempt = transfer();
        }
        assert.equal(attempt.curlExit, 0, "release asset transfer failed");
        assert.equal(
            attempt.httpStatus,
            attempt.offset ? 206 : 200,
            "unexpected asset response",
        );
        assert.equal(attempt.savedBytes, bytes, "release asset size mismatch");
        assert.equal(
            await fileSha256(partial),
            sha256,
            "release asset SHA-256 mismatch",
        );

        const complete = path.join(evidence, "asset.bin");
        renameSync(partial, complete);
        Object.assign(receipt, {
            status: "RELEASE_ASSET_VERIFIED",
            exit: 0,
            file: complete,
        });
    } catch (error) {
        receipt.error = error.message;
    }
    writeFileSync(
        path.join(evidence, "receipt.json"),
        JSON.stringify(receipt, null, 2) + "\n",
        { flag: "wx" },
    );
    return receipt;
}

if (
    process.argv[1] &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
    const [assetUrl, bytes, sha256, evidenceRoot, ...extra] =
        process.argv.slice(2);
    try {
        assert(
            evidenceRoot && extra.length === 0,
            "Usage: download-release-asset.mjs <asset-api-url> <bytes> <sha256> <evidence-root>",
        );
        const receipt = await downloadReleaseAsset({
            assetUrl,
            bytes: Number(bytes),
            sha256,
            evidenceRoot,
        });
        console.log(JSON.stringify(receipt, null, 2));
        process.exitCode = receipt.exit;
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}
