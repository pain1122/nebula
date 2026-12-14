import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = new URL('../../', import.meta.url);
const statePath = fileURLToPath(new URL('.local/phone-demo/restore.json', root));
assert.ok(fs.existsSync(statePath), 'No pending phone-preview settings to restore.');
const { prior, applied } = JSON.parse(fs.readFileSync(statePath, 'utf8'));
assert.deepEqual(Object.keys(prior).sort(), ['APP_DEBUG', 'SANCTUM_STATEFUL_DOMAINS']);
assert.deepEqual(Object.keys(applied).sort(), Object.keys(prior).sort());
const envPath = fileURLToPath(new URL('.env', root));
const lines = fs.readFileSync(envPath, 'utf8').split('\n');
for (const key of Object.keys(applied)) assert.deepEqual(lines.filter(line => line.startsWith(key + '=')).map(line => line.trimEnd()), [applied[key]], 'Settings changed since activation; review rather than overwrite.');
fs.writeFileSync(envPath, lines.flatMap(line => {
  const key = Object.keys(prior).find(item => line.startsWith(item + '='));
  return key ? prior[key] === null ? [] : [prior[key]] : [line];
}).join('\n'));
fs.unlinkSync(statePath);
console.log('Restored only the temporary phone-preview login/debug settings.');
