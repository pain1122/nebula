import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { makeBrowserCollector } from './build-browser-image-collectors.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = resolve(here, '../../../.local/wordpress-import', `browser-synthetic-${randomBytes(6).toString('hex')}`);
await mkdir(fixtures, { recursive: true });
const core = await readFile(join(here, 'collect-source-images.php'), 'utf8');
const template = await readFile(join(here, 'source-image-browser.template.php'), 'utf8');
const sites = Object.fromEntries(['profile', 'main'].map(site => [site, { origin: `https://${site}.example.invalid`, files: [
  { path: '2026/01/exact.png' }, { path: '2026/01/photo-300x200.png' }, { path: '2026/01/missing.png' },
] }]));
const manifest = { schema_version: 1, purpose: 'wordpress-source-image-collection', sites };
for (const site of ['profile', 'main', 'expired']) {
  await writeFile(join(fixtures, `${site}.php`), makeBrowserCollector({ core, template, manifest,
    site: site === 'expired' ? 'main' : site, packageId: '1234567890abcdef', token: 'a'.repeat(64),
    expires: site === 'expired' ? 1 : Math.floor(Date.now() / 1000) + 3600 }), { flag: 'wx' });
}
const image = 'sha256:18eb9257e28f6dc11d59abba7691fe37b1d334a2429ce2be3b5cfb7b1a09f746';
for (const noIni of [false, true]) {
  const result = spawnSync('docker', ['run', '--rm', '--pull', 'never', '--network', 'none', '--read-only', '--init',
    '--user', '33:33', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true',
    '--memory', '256m', '--memory-swap', '256m', '--cpus', '1', '--pids-limit', '16',
    '--tmpfs', '/tmp:rw,noexec,nosuid,nodev,size=64m,mode=1777',
    '--mount', `type=bind,source=${here},target=/tool,readonly`,
    '--mount', `type=bind,source=${fixtures},target=/fixtures,readonly`, image,
    'php', ...(noIni ? ['-n'] : []), '/tool/test-source-image-browser.php', '/fixtures'], { encoding: 'utf8', timeout: 60000 });
  if (result.error || result.status !== 0) throw Error(result.error?.message ?? result.stderr + result.stdout);
  process.stdout.write(result.stdout);
}
