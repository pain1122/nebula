import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const scope = Object.freeze({
  name: "checkupino_wordpress_import_acceptance",
  container: "checkupino_wordpress_import_acceptance_db",
  runner: "checkupino_wordpress_import_acceptance_php",
  network: "checkupino_wordpress_import_acceptance_internal",
  host: "wordpress-import-acceptance-db",
  database: "checkupino_wordpress_import_acceptance",
  user: "wordpress_import_acceptance",
  mysqlImage: "sha256:7dcddc01f13bab2f15cde676d44d01f61fc9f99fe7785e86196dfc07d358ae2b",
  phpImage: "sha256:18eb9257e28f6dc11d59abba7691fe37b1d334a2429ce2be3b5cfb7b1a09f746",
});
const owner = "org.checkupino.wordpress-import-acceptance";
const tmpfs = {
  "/var/lib/mysql": "size=512m,mode=0700,uid=999,gid=999",
  "/var/run/mysqld": "size=4m,mode=0755,uid=999,gid=999",
  "/tmp": "size=32m,mode=1777",
};
const cases = [
  "additive_ddl_and_empty_rollback",
  "competing_first_delivery_and_replay",
  "audit_and_checkpoint_rollback_resume",
  "local_edit_and_authority_contention",
  "dependency_and_slug_conflicts",
  "long_body_history_and_publication_holds",
  "native_constraints_and_populated_rollback",
];
const [mode = "--preflight", ...extra] = process.argv.slice(2);
assert(
  !extra.length && ["--preflight", "--run", "--cleanup"].includes(mode),
  "Use --preflight, --run or --cleanup.",
);
const root = path.resolve(fileURLToPath(new URL("../../../", import.meta.url)));
process.chdir(root);
const receiptRoot = ".local/wordpress-import";
const probe = "scripts/content/wordpress/probe-import-mysql.php";
const sourceReceipt = `${receiptRoot}/pilot-persistence-source-2026-11-20/closeout.json`;

function docker(args, timeout = 20000) {
  return spawnSync("docker", args, {
    encoding: "utf8",
    windowsHide: true,
    timeout,
    maxBuffer: 1024 * 1024,
  });
}
function go(args, timeout) {
  const result = docker(args, timeout);
  assert.equal(
    result.status,
    0,
    `Disposable Docker ${args[0]} check failed. Raw output suppressed.`,
  );
  return result.stdout.trim();
}
const names = (args) => go(args).split(/\r?\n/u).filter(Boolean);
const inspect = (type, id) => JSON.parse(go([type, "inspect", id, "--format", "{{json .}}"]));
const sha = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const ownedContainers = () =>
  names(["ps", "-a", "--filter", `label=${owner}=${scope.name}`, "--format", "{{.Names}}"]);
const containerExists = (name = scope.container) =>
  names(["ps", "-a", "--format", "{{.Names}}"]).includes(name);
const networkExists = () =>
  names(["network", "ls", "--format", "{{.Name}}"]).includes(scope.network);

function admitNetwork(net) {
  assert(
    net.Name === scope.network &&
      net.Internal === true &&
      net.Driver === "bridge" &&
      net.Labels[owner] === scope.name,
    "Dedicated internal acceptance network required.",
  );
}
function admit(db, net, healthy) {
  admitNetwork(net);
  const host = db.HostConfig;
  const members = Object.values(net.Containers ?? {}).map(({ Name }) => Name);
  assert(
    db.Name === `/${scope.container}` &&
      db.Config.Labels[owner] === scope.name &&
      db.Image === scope.mysqlImage &&
      db.Config.User === "999:999" &&
      db.RestartCount === 0 &&
      host.ReadonlyRootfs &&
      !host.Privileged &&
      host.Init &&
      host.RestartPolicy.Name === "no" &&
      host.Memory === 1073741824 &&
      host.MemorySwap === 1073741824 &&
      host.NanoCpus === 1000000000 &&
      host.PidsLimit === 64 &&
      Object.keys(host.PortBindings ?? {}).length === 0 &&
      !db.Mounts.length,
    "Pinned, bounded tmpfs-only MySQL required.",
  );
  assert.deepEqual(host.Tmpfs, tmpfs);
  assert.deepEqual(host.CapDrop, ["ALL"]);
  assert.deepEqual(host.CapAdd ?? [], []);
  assert.deepEqual(host.SecurityOpt, ["no-new-privileges:true"]);
  assert.deepEqual(Object.keys(db.NetworkSettings.Networks), [scope.network]);
  assert(
    (db.NetworkSettings.Networks[scope.network].Aliases ?? []).includes(scope.host),
    "Disposable database alias differs.",
  );
  assert.deepEqual(ownedContainers(), [scope.container]);
  assert.deepEqual(
    members,
    db.State.Running ? [scope.container] : [],
    "Foreign or active test client on the acceptance network.",
  );
  if (healthy)
    assert(
      db.State.Running && db.State.Health?.Status === "healthy" && !db.State.OOMKilled,
      "Disposable MySQL is not healthy.",
    );
  const env = Object.fromEntries(
    db.Config.Env.map((value) => {
      const split = value.indexOf("=");
      return [value.slice(0, split), value.slice(split + 1)];
    }),
  );
  assert(
    env.MYSQL_DATABASE === scope.database &&
      env.MYSQL_USER === scope.user &&
      /^[a-f0-9]{32}$/.test(env.MYSQL_PASSWORD ?? ""),
    "Disposable schema and generated credential required.",
  );
  return env.MYSQL_PASSWORD;
}

if (mode === "--cleanup") {
  assert(!containerExists(scope.runner), "Wait for the exact test client to exit before cleanup.");
  assert(networkExists(), "The exact acceptance network must be present.");
  const net = inspect("network", scope.network);
  admitNetwork(net);
  if (containerExists()) {
    const db = inspect("container", scope.container);
    admit(db, net, false);
    if (db.State.Running) go(["stop", "--time", "15", db.Id], 25000);
    go(["rm", db.Id]);
  } else {
    assert(
      ownedContainers().length === 0 && Object.keys(net.Containers ?? {}).length === 0,
      "Acceptance network is not empty.",
    );
  }
  go(["network", "rm", net.Id]);
  assert(!containerExists() && !networkExists(), "Acceptance resources remain.");
  console.log(JSON.stringify({ acceptance_cleanup: "verified", retained_evidence: true }));
  process.exit(0);
}

const approved = JSON.parse(fs.readFileSync(sourceReceipt, "utf8"));
assert.equal(approved.scope, "approved_draft_persistence_source_only");
for (const { file, sha256 } of [...approved.source, approved.fixed_pilot_receipt])
  assert.equal(sha(file), sha256, `Reviewed source or evidence changed: ${file}`);
const sourceFiles = [
  ...new Set([
    ...approved.source.map(({ file }) => file),
    sourceReceipt,
    probe,
    "scripts/content/wordpress/verify-import-mysql.mjs",
    "scripts/content/wordpress/snapshot-catalog.php",
    "composer.lock",
    "routes/api.php",
    "bootstrap/app.php",
    "app/Services/Content/ArticleContent.php",
    "app/Services/Content/ArticleSnapshots.php",
    "app/Services/Content/ArticleBodyPolicy.php",
    "app/Services/Content/ArticleComposer.php",
    "app/Services/Content/ArticleDuePublisher.php",
    "app/Services/Content/ArticlePublicationSchedules.php",
    "app/Services/Content/ArticleAdministrationRead.php",
    "app/Services/AuditLogger.php",
  ]),
];
const sources = sourceFiles.map((file) => ({ file, sha256: sha(file) }));
for (const image of [scope.mysqlImage, scope.phpImage])
  assert.equal(go(["image", "inspect", image, "--format", "{{.Id}}"]), image);
const fresh =
  !containerExists() &&
  !containerExists(scope.runner) &&
  !networkExists() &&
  ownedContainers().length === 0;
const acceptedRun = fs
  .readdirSync(receiptRoot)
  .some(
    (name) =>
      /^native-import-mysql-\d+$/u.test(name) &&
      fs.existsSync(path.join(receiptRoot, name, "acceptance.json")),
  );
if (mode === "--preflight") {
  console.log(
    JSON.stringify({
      preflight: "passed",
      pinned_local_images: 2,
      source_bindings: sources.length,
      cases,
      disposable_resources_absent: fresh,
      accepted_receipt_present: acceptedRun,
    }),
  );
  process.exit(0);
}
assert(!acceptedRun, "The accepted native receipt closes this writer run.");
assert(
  fresh,
  "A first run requires absent disposable resources. Retain evidence and use the explicit cleanup command.",
);

function unrelatedRuntime() {
  return names(["ps", "-a", "--no-trunc", "--format", "{{json .}}"])
    .map(JSON.parse)
    .filter(({ Names }) => Names !== scope.container)
    .map(({ ID, Names, Image, State }) => ({ ID, Names, Image, State }))
    .sort((a, b) => a.Names.localeCompare(b.Names));
}
function liveCatalog() {
  if (!containerExists("checkupino_app")) return null;
  const state = go([
    "container",
    "inspect",
    "checkupino_app",
    "--format",
    '{{.State.Running}}|{{index .Config.Labels "com.docker.compose.project"}}|{{index .Config.Labels "com.docker.compose.service"}}',
  ]);
  assert.match(
    state,
    /^(true|false)\|checkupino\|app$/u,
    "Live snapshot must use the exact existing app.",
  );
  if (state.startsWith("false")) return null;
  const snapshot = JSON.parse(
    go([
      "exec",
      "--user",
      "33:33",
      "--workdir",
      "/var/www",
      "checkupino_app",
      "php",
      "scripts/content/wordpress/snapshot-catalog.php",
    ]),
  );
  assert.equal(snapshot.scope, "read_only_stabilization_catalog");
  assert.equal(snapshot.writes, 0);
  return Object.fromEntries(
    ["catalog_revision", "entities_hash", "jobs_count", "jobs_hash"].map((key) => [
      key,
      snapshot[key],
    ]),
  );
}
const before = { containers: unrelatedRuntime(), live: liveCatalog() };
const attempt = path.join(receiptRoot, `native-import-mysql-${Date.now()}`);
fs.mkdirSync(attempt, { mode: 0o700 });
const write = (file, data) =>
  fs.writeFileSync(path.join(attempt, file), `${JSON.stringify(data, null, 2)}\n`, {
    flag: "wx",
    mode: 0o600,
  });
let stage = "provision";
let probeEvidence = [];
try {
  const password = randomBytes(16).toString("hex");
  go([
    "network",
    "create",
    "--driver",
    "bridge",
    "--internal",
    "--label",
    `${owner}=${scope.name}`,
    scope.network,
  ]);
  const dbArgs = [
    "run",
    "--detach",
    "--pull",
    "never",
    "--name",
    scope.container,
    "--label",
    `${owner}=${scope.name}`,
    "--network",
    scope.network,
    "--network-alias",
    scope.host,
    "--user",
    "999:999",
    "--read-only",
    "--init",
    "--restart",
    "no",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges:true",
    "--memory",
    "1g",
    "--memory-swap",
    "1g",
    "--cpus",
    "1",
    "--pids-limit",
    "64",
    "--log-driver",
    "json-file",
    "--log-opt",
    "max-size=2m",
    "--log-opt",
    "max-file=1",
    "--health-cmd",
    `MYSQL_PWD="$MYSQL_PASSWORD" mysql --protocol=tcp --host=127.0.0.1 --user=${scope.user} --database=${scope.database} --batch --skip-column-names --execute="SELECT 1"`,
    "--health-start-period",
    "20s",
    "--health-interval",
    "5s",
    "--health-timeout",
    "5s",
    "--health-retries",
    "15",
  ];
  for (const [dir, flags] of Object.entries(tmpfs)) dbArgs.push("--tmpfs", `${dir}:${flags}`);
  dbArgs.push(
    "--env",
    `MYSQL_DATABASE=${scope.database}`,
    "--env",
    `MYSQL_USER=${scope.user}`,
    "--env",
    `MYSQL_PASSWORD=${password}`,
    "--env",
    "MYSQL_RANDOM_ROOT_PASSWORD=yes",
    scope.mysqlImage,
    "--innodb-buffer-pool-size=67108864",
    "--innodb-redo-log-capacity=33554432",
    "--skip-log-bin",
  );
  go(dbArgs, 30000);
  console.log("Disposable MySQL created. Waiting for its isolated health check.");
  stage = "admission";
  const deadline = Date.now() + 90000;
  for (;;) {
    const state = inspect("container", scope.container).State;
    assert(
      state.Running && !state.OOMKilled && Date.now() < deadline,
      "Disposable MySQL readiness failed.",
    );
    if (state.Health?.Status === "healthy") break;
    await delay(2000);
  }
  assert.equal(
    admit(inspect("container", scope.container), inspect("network", scope.network), true),
    password,
  );

  stage = "native_probe";
  console.log("Running the seven native MySQL acceptance cases.");
  const temp = "/tmp/checkupino-wordpress-import-mysql";
  const args = [
    "run",
    "--rm",
    "--pull",
    "never",
    "--name",
    scope.runner,
    "--network",
    scope.network,
    "--read-only",
    "--init",
    "--user",
    "33:33",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges:true",
    "--memory",
    "512m",
    "--memory-swap",
    "512m",
    "--cpus",
    "1",
    "--pids-limit",
    "32",
    "--tmpfs",
    "/tmp:rw,noexec,nosuid,nodev,size=96m,mode=1777",
    "--tmpfs",
    "/var/www/bootstrap/cache:rw,noexec,nosuid,nodev,size=8m,mode=0700,uid=33,gid=33",
    "--workdir",
    "/var/www",
  ];
  for (const source of [
    "app",
    "config",
    "database",
    "routes",
    "vendor",
    "composer.json",
    "bootstrap/app.php",
    "bootstrap/providers.php",
    probe,
  ])
    args.push(
      "--mount",
      `type=bind,source=${path.join(root, source)},target=/var/www/${source},readonly`,
    );
  for (const [key, value] of Object.entries({
    CHECKUPINO_WORDPRESS_IMPORT_MYSQL: "true",
    APP_ENV: "testing",
    APP_DEBUG: "false",
    APP_KEY: "base64:YWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWE=",
    DB_CONNECTION: "mysql",
    DB_HOST: scope.host,
    DB_PORT: "3306",
    DB_DATABASE: scope.database,
    DB_USERNAME: scope.user,
    DB_PASSWORD: password,
    DB_URL: "",
    DB_SOCKET: "",
    CACHE_STORE: "array",
    SESSION_DRIVER: "array",
    QUEUE_CONNECTION: "database",
    MAIL_MAILER: "array",
    LOG_CHANNEL: "null",
    BCRYPT_ROUNDS: "4",
    MEDICAL_SCAN_ENABLED: "false",
    MEDICAL_STORAGE_DRIVER: "local",
    LARAVEL_STORAGE_PATH: temp,
    APP_CONFIG_CACHE: `${temp}/config.php`,
    APP_ROUTES_CACHE: `${temp}/routes.php`,
    VIEW_COMPILED_PATH: `${temp}/framework/views`,
  }))
    args.push("--env", `${key}=${value}`);
  const run = docker([...args, scope.phpImage, "php", probe, "parent"], 210000);
  probeEvidence = (run.stderr ?? "").split(/\r?\n/u).flatMap((line) => {
    try {
      const row = JSON.parse(line);
      if (row.wordpress_import_case && cases.includes(row.wordpress_import_case.name)) return [row];
      if (row.wordpress_import_failure && /^[A-Za-z0-9_\\]{1,120}$/u.test(row.error_class))
        return [
          {
            wordpress_import_failure: true,
            stage: row.stage,
            error_class: row.error_class,
            source_line: row.source_line,
            mysql_code: row.mysql_code,
            assertion: row.assertion,
          },
        ];
    } catch {
      /* Ignore all unstructured output. */
    }
    return [];
  });
  assert.equal(run.status, 0, "Native probe failed.");
  assert(!run.stdout.includes(password), "Private test credential appeared in the probe output.");
  const result = JSON.parse(run.stdout);
  assert(
    result.acceptance === "passed" &&
      result.database === scope.database &&
      result.isolation === "REPEATABLE-READ",
  );
  assert.deepEqual(
    result.cases.map(({ name }) => name),
    cases,
  );
  assert(
    result.cases.every(({ passed }) => passed === true) &&
      result.unrelated_fixture_rows_preserved === true,
  );
  assert.deepEqual(result.cases[1].outcomes, [201, 409]);
  assert.equal(result.cases[1].observed_waiting_connections, 2);

  stage = "preservation";
  const removalDeadline = Date.now() + 5000;
  while (containerExists(scope.runner) && Date.now() < removalDeadline) await delay(200);
  assert(!containerExists(scope.runner), "Temporary test client still exists.");
  admit(inspect("container", scope.container), inspect("network", scope.network), true);
  assert.deepEqual({ containers: unrelatedRuntime(), live: liveCatalog() }, before);
  for (const { file, sha256 } of sources)
    assert.equal(sha(file), sha256, `Source changed during the native gate: ${file}`);
  write("acceptance.json", {
    ...result,
    checked_at: new Date().toISOString(),
    scope: scope.name,
    sources,
    live_before_after_equal: true,
    live_observed: before.live,
  });
  console.log(
    JSON.stringify({
      acceptance: "passed",
      cases: cases.length,
      evidence: path.join(attempt, "acceptance.json"),
    }),
  );
} catch (error) {
  write("failed.json", {
    acceptance: "failed",
    stage,
    error_class: error.constructor.name,
    probe: probeEvidence,
    sources,
  });
  console.error(
    `Disposable MySQL acceptance stopped at ${stage}. Evidence: ${path.join(attempt, "failed.json")}`,
  );
  process.exitCode = 1;
}
