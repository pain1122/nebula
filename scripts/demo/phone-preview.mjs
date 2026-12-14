import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Dedicated temporary preview; never replaces the normal static-admin container.
const root = fileURLToPath(new URL('../../', import.meta.url));
const frontend = path.join(root, 'frontend');
const publicUrl = new URL(process.argv[2] || 'https://invalid.example');
assert.ok(/^https:\/\/[a-z0-9-]+\.trycloudflare\.com\/?$/.test(process.argv[2] || ''), 'Pass the exact HTTPS trycloudflare URL.');
assert.ok(process.argv.length === 3 || process.argv[3] === '--check' && process.argv.length === 4, 'Only URL and optional --check are supported.');
const envPath = path.join(root, '.env');
assert.ok(!fs.existsSync(path.join(root, 'bootstrap/cache/config.php')), 'Cached Laravel config found: stop and review before activation.');
const directory = path.join(root, '.local/phone-demo');
const statePath = path.join(directory, 'restore.json');
assert.ok(!fs.existsSync(statePath), 'Prior preview recovery is pending; use restore-phone-preview.mjs first.');
const original = fs.readFileSync(envPath, 'utf8');
const keys = ['SANCTUM_STATEFUL_DOMAINS', 'APP_DEBUG'];
const lines = original.split('\n');
const findLine = (rows, key) => rows.filter(line => line.startsWith(key + '='));
const prior = Object.fromEntries(keys.map(key => {
  const found = findLine(lines, key);
  assert.ok(found.length <= 1, 'Duplicate environment key: ' + key);
  return [key, found[0] ?? null];
}));
const stateful = (prior.SANCTUM_STATEFUL_DOMAINS?.split('=').slice(1).join('=') || '').trim().replace(/^(['"])(.*)\1$/, '$2');
assert.ok(!stateful.includes('$'), 'Review interpolated stateful-domain configuration first.');
const domains = stateful ? stateful.split(',') : ['localhost', 'localhost:3000', 'localhost:8080', '127.0.0.1', '127.0.0.1:3000', '127.0.0.1:8080'];
const applied = { SANCTUM_STATEFUL_DOMAINS: 'SANCTUM_STATEFUL_DOMAINS=' + [...new Set([...domains, publicUrl.hostname])].join(','), APP_DEBUG: 'APP_DEBUG=false' };
const require = createRequire(path.join(frontend, 'package.json'));
const { build, preview } = await import(pathToFileURL(require.resolve('vite')).href);
const health = await fetch('http://127.0.0.1:8080/up', { signal: AbortSignal.timeout(10000) });
assert.equal(health.status, 200, 'Start the existing backend first.');
if (process.argv[3] === '--check') {
  console.log('PASS: URL, dependencies, uncached config and backend health; no build/configuration change.');
  process.exit(0);
}
fs.mkdirSync(directory, { recursive: true });
process.env.VITE_BACKEND_URL = publicUrl.origin;
process.env.VITE_API_BASE_URL = publicUrl.origin + '/api';
process.chdir(frontend);
await build({ root: frontend, configFile: path.join(frontend, 'vite.config.ts'), build: { outDir: path.join(directory, 'panel'), emptyOutDir: true } });
assert.equal(fs.readFileSync(envPath, 'utf8'), original, 'Environment changed during build; no activation performed.');
let server;
let restored = false;
function restore() {
  if (restored) return;
  restored = true;
  if (!fs.existsSync(statePath)) return;
  const rows = fs.readFileSync(envPath, 'utf8').split('\n');
  for (const key of keys) assert.deepEqual(findLine(rows, key).map(line => line.trimEnd()), [applied[key]], 'Concurrent environment change: preserve restore.json and review ' + key);
  const result = rows.flatMap(line => {
    const key = keys.find(item => line.startsWith(item + '='));
    return key ? prior[key] === null ? [] : [prior[key]] : [line];
  });
  fs.writeFileSync(envPath, result.join('\n'));
  fs.unlinkSync(statePath);
  console.log('Temporary login/debug settings restored.');
}
const proxy = () => ({
  target: 'http://127.0.0.1:8080', changeOrigin: false,
  configure(instance) {
    instance.on('proxyRes', response => {
      if (response.headers['set-cookie']) response.headers['set-cookie'] = response.headers['set-cookie'].map(cookie => /;\s*secure(?:;|$)/i.test(cookie) ? cookie : cookie + '; Secure');
      response.headers['cache-control'] = 'private, no-store';
    });
  },
});
try {
  const modified = [...lines];
  for (const key of keys) {
    const index = modified.findIndex(line => line.startsWith(key + '='));
    if (index < 0) modified.push(applied[key]); else modified[index] = applied[key] + (modified[index].endsWith('\r') ? '\r' : '');
  }
  fs.writeFileSync(statePath, JSON.stringify({ prior, applied }, null, 2), { flag: 'wx' });
  fs.writeFileSync(envPath, modified.join('\n'));
  server = await preview({ root: frontend, configFile: path.join(frontend, 'vite.config.ts'), build: { outDir: path.join(directory, 'panel') },
    preview: { host: '127.0.0.1', port: 8090, strictPort: true, allowedHosts: [publicUrl.hostname],
      proxy: { '/api/': proxy(), '/sanctum/': proxy(), '^/(login|logout)$': proxy() } } });
  console.log('READY: ' + publicUrl.origin + '/panel/ (keep both terminals open; Ctrl+C here restores settings)');
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { try { await server.httpServer.close(); restore(); process.exit(0); } catch { console.error('Restore requires review; preserve .local/phone-demo/restore.json.'); process.exit(1); } });
  process.once('exit', () => { if (!restored) { try { restore(); } catch { console.error('Restore requires review; preserve .local/phone-demo/restore.json.'); } } });
} catch (error) {
  try { restore(); } catch { console.error('Restore requires review; preserve .local/phone-demo/restore.json.'); }
  throw error;
}
