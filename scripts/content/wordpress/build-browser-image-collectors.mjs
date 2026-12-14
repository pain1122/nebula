// Generates private, per-site, expiring browser helpers. Never runs on the source host.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { randomBytes, createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

export function makeBrowserCollector({ core, template, manifest, site, packageId, token, expires }) {
  if (!['profile', 'main'].includes(site) || !/^[a-f0-9]{16}$/.test(packageId)
    || !/^[a-f0-9]{64}$/.test(token) || !Number.isSafeInteger(expires)) throw Error('Invalid fixed browser configuration.');
  if (manifest.schema_version !== 1 || manifest.purpose !== 'wordpress-source-image-collection'
    || !Array.isArray(manifest.sites?.[site]?.files) || manifest.sites[site].files.length < 1
    || manifest.sites[site].files.length > 200) throw Error('Invalid bounded per-site manifest.');
  if (!template.includes('// __COLLECTOR_LIBRARY__') || !template.includes('// __BROWSER_CONFIG__')) throw Error('Template markers missing.');
  const selected = { schema_version: 1, purpose: manifest.purpose, sites: { [site]: manifest.sites[site] } };
  const config = {
    WP_BROWSER_SITE: site, WP_BROWSER_PACKAGE: packageId, WP_BROWSER_EXPIRES: expires,
    WP_BROWSER_TOKEN_HASH: createHash('sha256').update(token).digest('hex'),
    WP_BROWSER_MANIFEST: Buffer.from(JSON.stringify(selected)).toString('base64'),
  };
  const definitions = Object.entries(config).map(([key, value]) => `define('${key}', ${typeof value === 'number' ? value : `'${value}'`});`).join('\n');
  return template.replace('// __COLLECTOR_LIBRARY__', `define('WP_IMAGE_COLLECTOR_LIBRARY', true);\n${core.replace(/^<\?php\s*/, '')}`)
    .replace('// __BROWSER_CONFIG__', definitions);
}

async function main() {
  const project = resolve(here, '../../..');
  const intake = join(project, '.local/wordpress-import');
  const manifest = JSON.parse(await readFile(join(intake, 'source-image-collection.json'), 'utf8'));
  const core = await readFile(join(here, 'collect-source-images.php'), 'utf8');
  const template = await readFile(join(here, 'source-image-browser.template.php'), 'utf8');
  const packageId = randomBytes(8).toString('hex');
  const token = randomBytes(32).toString('hex');
  const expires = Math.floor(Date.now() / 1000) + 72 * 3600;
  const directory = join(intake, `directadmin-${packageId}`);
  await mkdir(directory, { recursive: false, mode: 0o700 });
  const helpers = [];
  for (const site of ['profile', 'main']) {
    const filename = `checkupino-${site}-${packageId}.php`;
    const body = makeBrowserCollector({ core, template, manifest, site, packageId, token, expires });
    await writeFile(join(directory, filename), body, { flag: 'wx', mode: 0o600 });
    const url = new URL(filename, manifest.sites[site].origin + '/').href;
    helpers.push({ site, filename, url, sha256: createHash('sha256').update(body).digest('hex') });
  }
  const instructions = [
    'DirectAdmin File Manager + browser only. No SSH required.',
    `Temporary export code: ${token}`,
    `Expires: ${new Date(expires * 1000).toLocaleString('en-GB', { timeZone: 'Asia/Tehran' })} Asia/Tehran`,
    '',
    ...helpers.map(h => `Upload ${h.filename} beside wp-load.php for ${h.site}; then open ${h.url}`),
    '',
    'Use HTTPS. Paste the code into the page and select Collect images, then Download ZIP.',
    'Return both ZIPs, including PARTIAL results. If PHP ZIP is unavailable, compress/download the shown private folder through File Manager.',
    'Do not upload instructions.txt. The helpers already contain their fixed per-site image lists.',
    'Remove only the two temporary PHP helpers after download. Keep the private export folders until receipt is verified.',
    'A failed/timed-out attempt is not repeated automatically; return run-state.json for diagnosis.',
  ].join('\n') + '\n';
  await writeFile(join(directory, 'instructions.txt'), instructions, { flag: 'wx', mode: 0o600 });
  await writeFile(join(directory, 'package-receipt.json'), JSON.stringify({ packageId, expires, helpers,
    source_hashes: { core: createHash('sha256').update(core).digest('hex'), template: createHash('sha256').update(template).digest('hex') },
    remote_execution: false }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ directory, helpers: helpers.map(({ site, filename, url }) => ({ site, filename, url })), expires_utc: new Date(expires * 1000).toISOString() }));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
