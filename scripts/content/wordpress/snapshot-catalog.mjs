import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const output = path.resolve(process.argv[2] ?? "");
const privateRoot = path.resolve(".local/wordpress-import");
if (
    !output.startsWith(privateRoot + path.sep) ||
    path.extname(output) !== ".json" ||
    fs.existsSync(output)
)
    throw Error("Supply a new private JSON output path.");
const state = execFileSync(
    "docker",
    [
        "inspect",
        "--format",
        '{{.State.Running}}|{{index .Config.Labels "com.docker.compose.project"}}|{{index .Config.Labels "com.docker.compose.service"}}',
        "checkupino_app",
    ],
    { encoding: "utf8" },
).trim();
if (state !== "true|checkupino|app")
    throw Error("The exact existing backend must be running.");
const result = execFileSync(
    "docker",
    [
        "exec",
        "--user",
        "33:33",
        "--workdir",
        "/var/www",
        "checkupino_app",
        "php",
        "scripts/content/wordpress/snapshot-catalog.php",
    ],
    { encoding: "utf8", timeout: 60000, maxBuffer: 2 * 1024 * 1024 },
);
const snapshot = JSON.parse(result);
if (
    snapshot.scope !== "read_only_stabilization_catalog" ||
    snapshot.writes !== 0 ||
    !Array.isArray(snapshot.entities)
)
    throw Error("Invalid read-only snapshot.");
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, JSON.stringify(snapshot, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
});
console.log(
    JSON.stringify({
        snapshot: output,
        articles: snapshot.entities.filter((e) => e.kind === "post").length,
        terms: snapshot.entities.filter((e) => e.kind !== "post").length,
        jobs: snapshot.jobs_count,
        writes: 0,
    }),
);
