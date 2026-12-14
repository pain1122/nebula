import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const intake = join(root, ".local/wordpress-import");
const archive = join(intake, "sapiba-edu-thumbnail-archives-2026-12-01");
const storage = join(root, "storage/app/private/sapiba-thumbnails");
const stage = join(intake, "sapiba-edu-remaining-2026-12-01");
const mode = process.argv[2];
assert(process.argv.length === 3 && ["--preview", "--all"].includes(mode), "Choose --preview or --all.");
const destination = join(stage, mode === "--preview" ? "preview-covers" : "covers");
const sha = (data) => createHash("sha256").update(data).digest("hex");
const archiveReceipt = readFileSync(join(archive, "verified-originals.json"));
const originals = JSON.parse(archiveReceipt).files;
const accepted = JSON.parse(readFileSync(join(archive, "local-preview-cover-assignment.json"), "utf8").replace(/^\uFEFF/u, ""));
const catalog = JSON.parse(readFileSync(join(stage, "package.json")));
const preview = new Map(Object.values(accepted.files).map((cover) => [cover.source_id, cover]));
const allowed = new Set([...Object.keys(catalog.previews).map(Number), ...catalog.posts.map((post) => post.source_id)]);
assert.equal(accepted.held_drafts, 3);
assert.equal(Object.keys(originals).length, 1390);
assert.equal(originals[22397], undefined);
const files = Object.values(originals).filter((image) => mode === "--all" || preview.has(image.source_id));
assert.equal(files.length, mode === "--all" ? 1390 : 3);
assert(files.every(({ source_id }) => Number.isSafeInteger(source_id) && allowed.has(source_id)));
assert(!existsSync(join(destination, "covers.json")), "This cover set is staged. Keep its verified manifest.");
mkdirSync(join(destination, "files"), { recursive: true });

// Decode only checked source bytes in a fresh browser tab with all network requests blocked.
async function encode(base64, mime, pinned) {
  const data = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([data], { type: mime }));
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 16777216) throw Error("Invalid cover dimensions.");
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    if (pinned && (width !== pinned.width || height !== pinned.height)) throw Error("Preview cover dimensions differ.");
    const widths = [...new Set([Math.floor(width / 4), Math.floor(width / 2)])].filter((size) => size >= 64);
    if (!pinned) widths.push(width);
    const sizes = [];
    for (const w of widths) {
      const h = Math.max(1, Math.round(height * w / width));
      const canvas = new OffscreenCanvas(w, h);
      const context = canvas.getContext("2d", { alpha: false });
      context.fillStyle = "#fff";
      context.fillRect(0, 0, w, h);
      context.imageSmoothingQuality = "high";
      context.drawImage(bitmap, 0, 0, w, h);
      const file = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.88 });
      if (file.type !== "image/jpeg" || !file.size || file.size > 4 * 1024 * 1024) throw Error("Invalid encoded JPEG.");
      const base64 = await new Promise((accept, reject) => {
        const reader = new FileReader();
        reader.onload = () => accept(reader.result.split(",")[1]);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      sizes.push({ width: w, height: h, data: base64 });
    }
    return sizes;
  } finally {
    bitmap.close();
  }
}

function saveImage(sourceId, { width, height, data }, pinned = null) {
  const bytes = pinned ? readFileSync(join(storage, pinned.id + ".jpg")) : Buffer.from(data, "base64");
  const digest = sha(bytes);
  assert(bytes.subarray(0, 3).toString("hex") === "ffd8ff");
  let id = pinned?.id;
  if (pinned) {
    assert.equal(digest, pinned.sha256);
    assert.equal(bytes.length, pinned.bytes);
  } else {
    let bits = BigInt("0x" + sha(sourceId + ":" + width + ":" + digest).slice(0, 32));
    id = "";
    for (let i = 0; i < 26; i++) {
      id = "0123456789abcdefghjkmnpqrstvwxyz"[Number(bits & 31n)] + id;
      bits >>= 5n;
    }
  }
  const target = join(destination, "files", id + ".jpg");
  if (existsSync(target)) assert.equal(sha(readFileSync(target)), digest, "Staged JPEG differs.");
  else writeFileSync(target, bytes, { flag: "wx" });
  return { id, width, height, bytes: bytes.length, sha256: digest };
}

const chrome = ["C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(existsSync);
assert(chrome, "Chrome or Edge is required for offline cover decoding.");
const profile = mkdtempSync(join(realpathSync(destination), "decoder-"));
const browser = spawn(chrome, ["--headless=new", "--no-first-run", "--no-default-browser-check",
  "--disable-background-networking", "--disable-extensions", "--remote-debugging-port=0",
  "--remote-debugging-address=127.0.0.1", `--user-data-dir=${profile}`, "about:blank"],
{ windowsHide: true, stdio: "ignore" });
const waiting = new Map();
let sequence = 0;
let socket;
function call(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const timeout = setTimeout(() => {
      waiting.delete(id);
      reject(Error("Cover decoder timed out at " + method));
    }, 30000);
    waiting.set(id, { resolve, reject, timeout });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

try {
  const marker = join(profile, "DevToolsActivePort");
  for (let i = 0; i < 100 && !existsSync(marker); i++) await new Promise((resolve) => setTimeout(resolve, 100));
  const port = readFileSync(marker, "utf8").split("\n")[0].trim();
  assert(/^\d+$/.test(port));
  const pages = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5000) }).then((response) => response.json());
  socket = new WebSocket(pages.find((page) => page.type === "page" && page.url === "about:blank").webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  socket.addEventListener("message", (event) => {
    const response = JSON.parse(String(event.data));
    const pending = waiting.get(response.id);
    if (!pending) return;
    clearTimeout(pending.timeout);
    waiting.delete(response.id);
    if (response.error) pending.reject(Error("Cover decoder failed."));
    else pending.resolve(response.result);
  });
  await call("Network.enable");
  await call("Network.setBlockedURLs", { urls: ["http://*", "https://*", "ftp://*", "file://*"] });
  const index = {};
  for (let offset = 0; offset < files.length; offset += 4) {
    await Promise.all(files.slice(offset, offset + 4).map(async (source) => {
      const id = source.source_id;
      const original = readFileSync(join(archive, "source", String(id)));
      assert(original.length === source.bytes && sha(original) === source.sha256, "Original differs for " + id);
      assert(["image/jpeg", "image/png", "image/webp"].includes(source.mime));
      const pinned = preview.get(id) ?? null;
      const args = [original.toString("base64"), source.mime, pinned];
      const result = await call("Runtime.evaluate", {
        awaitPromise: true, returnByValue: true,
        expression: `(${encode})(...${JSON.stringify(args)})`,
      });
      assert(!result.exceptionDetails && result.result.value, "Cover decode failed for " + id);
      const sizes = result.result.value;
      const primary = pinned ? saveImage(id, pinned, pinned) : saveImage(id, sizes.pop());
      const variants = sizes.filter(({ data }) => Buffer.byteLength(data, "base64") < primary.bytes).map((size) => saveImage(id, size));
      index[id] = { ...primary, source_id: id, attachment_id: source.attachment_id, variants };
    }));
    const encoded = Math.min(offset + 4, files.length);
    if (encoded % 100 === 0 || encoded === files.length) console.log(JSON.stringify({ encoded }));
  }
  const manifest = JSON.stringify({ schema_version: 1, source_receipt_sha256: sha(archiveReceipt), files: index }) + "\n";
  writeFileSync(join(destination, "covers.json"), manifest, { flag: "wx" });
  console.log(JSON.stringify({ covers: files.length, variants: Object.values(index).flatMap((cover) => cover.variants).length,
    sha256: sha(manifest), folder: destination }));
} finally {
  socket?.close();
  browser.kill();
  for (const pending of waiting.values()) clearTimeout(pending.timeout);
  if (existsSync(profile) && realpathSync(profile) === profile) {
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 }); } catch { /* Chrome may still be closing. */ }
  }
}
