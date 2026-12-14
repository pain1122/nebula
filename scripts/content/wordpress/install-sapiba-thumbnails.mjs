import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomFillSync } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const intake = realpathSync(join(project, '.local/wordpress-import'));
assert.equal(process.argv.length, 3, 'Supply the verified private archive staging directory.');
const stage = realpathSync(process.argv[2]);
assert.equal(dirname(stage), intake, 'Use a direct child of the private WordPress intake directory.');
const receiptBytes = readFileSync(join(stage, 'verified-originals.json'));
const input = JSON.parse(receiptBytes);
const files = Object.entries(input.files);
assert.equal(files.length, 793);
assert.equal(input.archives.length, 10);
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const ulidPattern = /^[0-7][0-9a-hjkmnp-tv-z]{25}$/;
const types = ['image/jpeg', 'image/png', 'image/webp'];

const privateRoot = realpathSync(join(project, 'storage/app/private'));
const installed = join(privateRoot, 'sapiba-thumbnails');
assert(!existsSync(installed), 'A local thumbnail set is already installed. Keep it as the active set until explicitly replacing it.');
const building = mkdtempSync(join(privateRoot, 'sapiba-thumbnails-building-'));
const profile = mkdtempSync(join(stage, 'decoder-'));
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
assert(chrome, 'The installed Chrome or Edge browser is needed to decode the images.');
const browser = spawn(chrome, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-extensions',
  '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true, stdio: 'ignore' });

// Runs in an empty offline browser tab. Only freshly encoded raster pixels are returned.
async function jpeg(base64, mime) {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mime }));
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 16777216) throw Error('Invalid decoded dimensions.');
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d', { alpha: false });
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    const file = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.91 });
    if (file.type !== 'image/jpeg' || !file.size || file.size > 4 * 1024 * 1024) throw Error('Invalid encoded raster.');
    const data = await new Promise((accept, reject) => {
      const reader = new FileReader();
      reader.onload = () => accept(reader.result.split(',')[1]);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    return { width, height, data };
  } finally {
    bitmap.close();
  }
}

function newId() {
  const value = Buffer.alloc(16);
  value.writeUIntBE(Date.now(), 0, 6);
  randomFillSync(value, 6);
  let number = BigInt(`0x${value.toString('hex')}`);
  let id = '';
  for (let i = 0; i < 26; i++) {
    id = '0123456789abcdefghjkmnpqrstvwxyz'[Number(number & 31n)] + id;
    number >>= 5n;
  }
  return id;
}

const pending = new Map();
const delay = (ms) => new Promise((accept) => setTimeout(accept, ms));
let ws;
let counter = 0;
function send(method, params = {}) {
  return new Promise((accept, reject) => {
    const id = ++counter;
    const timer = setTimeout(() => { pending.delete(id); reject(Error(`Browser command timed out: ${method}`)); }, 30000);
    pending.set(id, { accept, reject, timer });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

try {
  const marker = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 120 && !existsSync(marker); i++) await delay(100);
  const port = readFileSync(marker, 'utf8').split('\n')[0].trim();
  assert(/^\d+$/.test(port));
  const base = `http://127.0.0.1:${port}`;
  const targets = await fetch(`${base}/json/list`, { signal: AbortSignal.timeout(5000) }).then((r) => r.json());
  ws = new WebSocket(targets.find((target) => target.type === 'page' && target.url === 'about:blank').webSocketDebuggerUrl);
  await new Promise((accept, reject) => { ws.addEventListener('open', accept, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data));
    const request = pending.get(message.id);
    if (!request) return;
    clearTimeout(request.timer);
    pending.delete(message.id);
    if (message.error) request.reject(Error('Browser command failed.'));
    else request.accept(message.result);
  });
  await send('Network.enable');
  await send('Network.setBlockedURLs', { urls: ['http://*', 'https://*', 'ftp://*', 'file://*'] });
  const version = await send('Browser.getVersion');
  const index = {};
  let completed = 0;
  let bytes = 0;
  for (let offset = 0; offset < files.length; offset += 4) {
    await Promise.all(files.slice(offset, offset + 4).map(async ([article, file]) => {
      assert(ulidPattern.test(article) && types.includes(file.mime));
      const original = readFileSync(join(stage, 'source', article));
      assert(original.length === file.bytes && sha(original) === file.sha256, `Staged source differs for post ${file.source_id}.`);
      const decoded = await send('Runtime.evaluate', { awaitPromise: true, returnByValue: true,
        expression: `(${jpeg})(${JSON.stringify(original.toString('base64'))},${JSON.stringify(file.mime)})` });
      assert(!decoded.exceptionDetails && decoded.result.value, `Could not decode the verified thumbnail for post ${file.source_id}.`);
      const image = decoded.result.value;
      const output = Buffer.from(image.data, 'base64');
      assert(output.length <= 4 * 1024 * 1024 && output.subarray(0, 3).toString('hex') === 'ffd8ff');
      const id = newId();
      writeFileSync(join(building, id + '.jpg'), output, { flag: 'wx', mode: 0o600 });
      index[article] = { id, source_id: file.source_id, width: image.width, height: image.height, bytes: output.length, sha256: sha(output) };
      bytes += output.length;
      completed++;
    }));
    if (completed % 100 === 0 || completed === files.length) console.log(JSON.stringify({ encoded: completed }));
  }
  assert.equal(Object.keys(index).length, files.length);
  const manifest = JSON.stringify({ schema_version: 1, source_receipt_sha256: sha(receiptBytes), files: index }, null, 2) + '\n';
  writeFileSync(join(building, 'index.json'), manifest, { flag: 'wx', mode: 0o600 });
  assert.equal(dirname(realpathSync(building)), privateRoot);
  assert.equal(dirname(installed), privateRoot);
  assert(!existsSync(installed));
  renameSync(building, installed);
  const result = { covers: completed, jpeg_bytes: bytes, decoder: version.product, index_sha256: sha(manifest), source_receipt_sha256: sha(receiptBytes) };
  writeFileSync(join(stage, 'installed.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify(result));
} finally {
  if (ws?.readyState === WebSocket.OPEN) {
    try { await send('Browser.close'); } catch { /* Close the exact temporary process below. */ }
    ws.close();
  }
  browser.kill();
  for (const request of pending.values()) clearTimeout(request.timer);
  if (existsSync(profile) && dirname(realpathSync(profile)) === stage && basename(profile).startsWith('decoder-')) {
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 }); } catch { /* The OS may still be closing the temporary profile. */ }
  }
}
