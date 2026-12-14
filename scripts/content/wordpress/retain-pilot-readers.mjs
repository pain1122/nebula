import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(fileURLToPath(new URL("../../../", import.meta.url)));
process.chdir(root);
const local = ".local/wordpress-import";
const nativeReceipt = `${local}/native-import-mysql-1795181480100/acceptance.json`;
const ordinaryReceipt = `${local}/stabilization-pilot-2026-11-19/verification-v1/article-contract.json`;
const [mode = "--preflight", ...extra] = process.argv.slice(2);
assert(!extra.length && ["--preflight", "--retain"].includes(mode), "Use --preflight or operator-owned --retain.");
const sha = (input) => createHash("sha256").update(input).digest("hex");
const bind = (file) => ({ file, sha256: sha(fs.readFileSync(file)) });
const native = bind(nativeReceipt);
assert.equal(native.sha256, "d67519c015090256f60bb1aceccc0dfee4f35c7c089bb37ecb945c0b9fa2d880", "Expected the accepted native receipt.");
const accepted = JSON.parse(fs.readFileSync(nativeReceipt, "utf8"));
assert(accepted.acceptance === "passed" && accepted.sources.length === 34
  && accepted.cases.length === 7 && accepted.cases.every(({ passed }) => passed)
  && accepted.live_before_after_equal, "Accepted native receipt required.");
const bodyPolicyFile = "app/Services/Content/ArticleBodyPolicy.php";
const sourceBindings = accepted.sources.map(({ file, sha256 }) => {
  const current = bind(file);
  if (current.sha256 === sha256) return current;
  assert.equal(file, bodyPolicyFile, `Accepted source changed: ${file}`);
  const historicalBodyPolicy = fs.readFileSync(file, "utf8")
    .replace("MAX_UTF16_UNITS = 500000;", "MAX_UTF16_UNITS = 250000;")
    .replace("MAX_UTF8_BYTES = 2000000;", "MAX_UTF8_BYTES = 1000000;")
    .replace("MAX_JSON_BYTES = 8388608;", "MAX_JSON_BYTES = 4194304;");
  assert.equal(sha(historicalBodyPolicy), sha256, "Only the article body capacity may differ from the native source receipt.");
  return current;
});
const original = JSON.parse(fs.readFileSync(`${local}/stabilization-pilot-2026-11-19/closeout.json`, "utf8"));
const ordinary = original.evidence.find(({ file }) => file === ordinaryReceipt);
assert(ordinary && bind(ordinaryReceipt).sha256 === ordinary.sha256, "Accepted ordinary specimens required.");

function call(command, args, { timeout = 20000, input, inherit = false, maxBuffer = 2 * 1024 * 1024 } = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", windowsHide: true, timeout, input,
    stdio: inherit ? "inherit" : "pipe", maxBuffer });
  assert.equal(result.status, 0, `${command} ${args[0]} failed (${result.error?.code || result.signal || result.status}).`);
  return result.stdout?.trim();
}
const docker = (args, options) => call("docker", args, options);
function container(name, project, service) {
  const output = docker(["container", "inspect", name, "--format",
    '{{.Id}}|{{.Image}}|{{.State.Running}}|{{index .Config.Labels "com.docker.compose.project"}}|{{index .Config.Labels "com.docker.compose.service"}}']);
  const [id, image, running, actualProject, actualService] = output.split("|");
  assert(running === "true" && actualProject === project && actualService === service, `Expected running ${project}/${service}.`);
  return { id, image };
}
const current = () => ({ php: container("checkupino_app", "checkupino", "app"), panel: container("checkupino_prod-admin-1", "checkupino_prod", "admin") });
const before = current();
const mounted = docker(["container", "inspect", "checkupino_app", "--format", '{{range .Mounts}}{{if eq .Destination "/var/www"}}{{.Source}}{{end}}{{end}}']);
assert.equal(path.resolve(mounted).toLowerCase(), root.toLowerCase(), "Expected the current workspace bound to /var/www.");
const backendPaths = ["app", "config", "routes", "resources/views", "database/migrations", "database/seeders", "database/factories",
  "artisan", "public/index.php", "bootstrap/app.php", "bootstrap/providers.php", "composer.json", "composer.lock", "vendor"];
for (const file of backendPaths) assert(fs.existsSync(file), `Backend archive input missing: ${file}`);
const vendorBinding = bind("vendor/composer/installed.json");
call("tar.exe", ["--version"]);
const sample = JSON.parse(fs.readFileSync(ordinaryReceipt, "utf8")).articles.find(({ source_id }) => source_id === 24288);
assert(sample.utf16_units === 153892, "Expected longest accepted ordinary pilot body.");
const phpCode = String.raw`require 'vendor/autoload.php';
$body=json_decode(file_get_contents('php://stdin', false, null, 0, 2097152), true, 12, JSON_THROW_ON_ERROR);
$default=new App\Services\Content\ArticleBodyPolicy();
$content=new App\Services\Content\ArticleContent(new App\Services\QuestionnaireRichTextSanitizer(), bodies:new App\Services\Content\ArticleBodyPolicy(20000,80000));
$stored=$content->prepare(['translations'=>['fa'=>$body+['seo'=>[]]]],2,true,true);
$atLimit='<p>'.str_repeat('ن',$default->writeUnits-strlen('<p></p>')).'</p>';
$boundary=$content->prepare(['translations'=>['fa'=>['title'=>'نمونه','body_html'=>$atLimit,'seo'=>[]]]],2,true,true);
echo json_encode(['hash'=>$content->hash($stored), 'exact'=>$stored['translations']['fa']['body_html']===$body['body_html'],
  'limits'=>$default->limits(),'boundary_exact'=>$boundary['translations']['fa']['body_html']===$atLimit], JSON_THROW_ON_ERROR);`;
const php = JSON.parse(docker(["exec", "-i", "--user", "33:33", "--workdir", "/var/www", "checkupino_app", "php", "-r", phpCode],
  { input: JSON.stringify({ title: sample.title, body_html: sample.body_html }) }));
assert(php.exact && php.hash === sample.content_hash, "Effective PHP must read the complete retained specimen at the lower writer bound.");
assert(php.boundary_exact, "Effective PHP must read a complete body at the new ceiling at the lower writer bound.");
const expanded = php.limits.body_utf16_units === 500000;
assert.deepEqual(php.limits, expanded
  ? { body_utf16_units: 500000, body_utf8_bytes: 2000000, json_bytes: 8388608 }
  : { body_utf16_units: 250000, body_utf8_bytes: 1000000, json_bytes: 4194304 });
const [unitPattern, bytePattern, jsonPattern] = expanded
  ? ["500000|5e5", "2000000|2e6", "8388608"]
  : ["250000|25e4|2[.]5e5", "1000000|1e6", "4194304"];

// Read only the static assets in either the exact running panel or the newly built offline image.
const inspectPanel = String.raw`set -eu
cd /usr/share/nginx/html/panel
test -s index.html
printf 'index|'; sha256sum index.html | cut -d ' ' -f 1
cd assets
for file in *.js; do
  units=0; bytes=0; json=0; hold=0; label=0; preview=0
  if grep -Eq 'body_utf16_units["]?[[:space:]]*:[[:space:]]*(${unitPattern})([^[:alnum:]_.]|$)' "$file"; then units=1; fi
  if grep -Eq 'body_utf8_bytes["]?[[:space:]]*:[[:space:]]*(${bytePattern})([^[:alnum:]_.]|$)' "$file"; then bytes=1; fi
  if grep -Eq 'json_bytes["]?[[:space:]]*:[[:space:]]*(${jsonPattern})([^[:alnum:]_.]|$)' "$file"; then json=1; fi
  if grep -Eq '(^|[^[:alnum:]_.])import_publication_hold([^[:alnum:]_.]|$)' "$file"; then hold=1; fi
  if grep -q 'content.blocker.import_publication_hold' "$file"; then label=1; fi
  if grep -q 'content.previewDraft' "$file"; then preview=1; fi
  if [ "$units$bytes$json$hold$label$preview" != 000000 ]; then
    printf '%s|%s|%s|%s|%s|%s|%s|' "$file" "$units" "$bytes" "$json" "$hold" "$label" "$preview"
    sha256sum "$file" | cut -d ' ' -f 1
  fi
done`;
function panelFacts(args) {
  const [index, ...rows] = docker([...args, "-s"], { input: `${inspectPanel}\n` }).split(/\r?\n/u);
  assert.match(index, /^index\|[a-f0-9]{64}$/u);
  const assets = rows.map((row) => {
    assert.match(row, /^[A-Za-z0-9_.-]+\.js(?:\|[01]){6}\|[a-f0-9]{64}$/u);
    const [file, ...values] = row.split("|");
    const [units, bytes, json, hold, label, preview, sha256] = values;
    return { file, long_limits: units + bytes + json === "111", import_hold: hold === "1", hold_translation_key: label === "1", preview: preview === "1", sha256 };
  });
  const compatible = ["long_limits", "import_hold", "hold_translation_key", "preview"].every((field) => assets.some((row) => row[field]));
  return { compatible, index_sha256: index.split("|")[1], assets };
}
const livePanel = panelFacts(["exec", "-i", "checkupino_prod-admin-1", "sh"]);
if (mode === "--preflight") {
  console.log(JSON.stringify({ preflight: "passed", native_bindings: sourceBindings.length, article_limits: php.limits, php_long_stored_read: true,
    backend_image: before.php.image, served_panel_image: before.panel.image, served_panel_compatible: livePanel.compatible }));
  process.exit(0);
}

const dest = path.resolve(local, `pilot-reader-candidate-${Date.now()}`);
fs.mkdirSync(dest, { mode: 0o700 });
const adminTag = `checkupino-admin:wp-pilot-compatible-${path.basename(dest).split("-").at(-1)}`;
const sourceArchive = path.join(dest, "backend-runtime-source.tar.gz");
const imageArchive = path.join(dest, "reader-images.tar");
const frontend = path.join(root, "frontend");
const topExclusions = new Set(["node_modules", "dist", "coverage", ".git", ".gitignore"]);
const envExamples = new Set([".env.example", ".env.production.example"]);
function frontendTree(directory, relative = "") {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const excludedEnv = (entry.name === ".env" || entry.name.startsWith(".env.")) && !envExamples.has(entry.name);
    if (!relative && (topExclusions.has(entry.name) || excludedEnv || entry.name.startsWith("npm-debug.log"))) continue;
    const disk = path.join(directory, entry.name);
    const safe = path.posix.join(relative, entry.name);
    if (entry.isDirectory()) files.push(...frontendTree(disk, safe));
    else {
      assert(entry.isFile(), `Unexpected frontend source entry: ${safe}`);
      files.push({ file: safe, sha256: sha(fs.readFileSync(disk)) });
    }
  }
  return files;
}
async function archiveHash(file) {
  const hash = createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return { file: path.relative(root, file).split(path.sep).join("/"), bytes: fs.statSync(file).size, sha256: hash.digest("hex") };
}
const frontendSources = frontendTree(frontend);
const frontendHash = sha(JSON.stringify(frontendSources));
console.log("Retaining the backend runtime source and installed dependencies in a private archive.");
call("tar.exe", ["-czf", sourceArchive, "--exclude=.env", "--exclude=.env.*", "--exclude=*.sql", "--exclude=*.sqlite", "--exclude=*.sqlite3",
  "-C", root, ...backendPaths], { timeout: 240000 });
const retainedFiles = new Set(call("tar.exe", ["-tzf", sourceArchive], { timeout: 120000, maxBuffer: 16 * 1024 * 1024 })
  .split(/\r?\n/u).map((file) => file.replace(/\/$/u, "")));
const backendBindings = sourceBindings.filter(({ file }) => backendPaths.some((rootPath) => file === rootPath || file.startsWith(`${rootPath}/`)));
for (const file of [...backendPaths, ...backendBindings.map(({ file }) => file), vendorBinding.file]) {
  assert(retainedFiles.has(file), `Backend archive entry missing: ${file}`);
}
console.log("Building the compatible panel image without changing the running panel.");
docker(["build", "--file", path.join(frontend, "Dockerfile"), "--target", "admin", "--tag", adminTag,
  "--label", `org.checkupino.reader-source-sha256=${frontendHash}`, "--build-arg", "VITE_BACKEND_URL=http://localhost:8080",
  "--build-arg", "VITE_DEFAULT_LOCALE=fa", "--build-arg", "VITE_FALLBACK_LOCALE=en", frontend], { timeout: 900000, inherit: true });
const adminId = docker(["image", "inspect", adminTag, "--format", "{{.Id}}"]);
assert.match(adminId, /^sha256:[a-f0-9]{64}$/u);
assert.equal(docker(["image", "inspect", adminId, "--format", '{{index .Config.Labels "org.checkupino.reader-source-sha256"}}']), frontendHash);
const candidate = panelFacts(["run", "--rm", "-i", "--pull", "never", "--network", "none", "--read-only", "--entrypoint=/bin/sh", adminId]);
assert(candidate.compatible, "Built panel is missing the long-reader, hold or Preview contract.");
console.log("Saving the compatible panel and pinned PHP base images in the private archive.");
docker(["image", "save", "--output", imageArchive, adminTag, before.php.image], { timeout: 240000 });
assert.deepEqual(current(), before);
for (const { file, sha256 } of [...sourceBindings, vendorBinding]) assert.equal(bind(file).sha256, sha256, `Source changed during retention: ${file}`);
assert.equal(sha(JSON.stringify(frontendTree(frontend))), frontendHash, "Frontend sources changed during the build.");
const archives = await Promise.all([archiveHash(sourceArchive), archiveHash(imageArchive)]);
const result = { retained: true, checked_at: new Date().toISOString(), native_receipt: native, ordinary,
  backend_image: before.php.image, backend_paths: backendPaths, backend_source_bindings: backendBindings,
  vendor: vendorBinding, longest_pilot_stored_read: sample.utf16_units, article_limits: php.limits,
  frontend_sha256: frontendHash, frontend_sources: frontendSources.length, panel: { tag: adminTag, id: adminId, ...candidate }, archives,
  running_images_unchanged: true, live_deploy_or_apply: false };
const receipt = path.join(dest, "retention.json");
fs.writeFileSync(receipt, `${JSON.stringify(result, null, 2)}\n`, { flag: "wx", mode: 0o600 });
console.log(JSON.stringify({ retained: true, panel_image: adminId, evidence: path.relative(root, receipt) }));
