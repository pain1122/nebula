import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {planDigest} from './production-resource-layout.mjs';
import {preparePrivateEnvironment} from './production-private-environment.mjs';
const hash=v=>createHash('sha256').update(v).digest('hex');
import {fixture,id} from './production-private-environment.fixture.mjs';
const prepare=f=>preparePrivateEnvironment(f.plan,f.approval,f.permit,f.inventory);
const parse=buffer=>Object.fromEntries(buffer.toString('utf8').trimEnd().split('\n').map(line=>{const i=line.indexOf('=');return [line.slice(0,i),line.slice(i+1)];}));
function repin(f){
  f.approval.inventory_sha256=planDigest(f.inventory);
  f.permit.inventory_sha256=f.approval.inventory_sha256;
  f.permit.approval_sha256=planDigest(f.approval);
}
test('two private files, strict secrets only, two owners isolated',()=>{
  const a=fixture(10),b=fixture(20),v=prepare(a),w=prepare(b);
  assert.deepEqual([...v.files.keys()],['mysql.env','runtime.env']);
  for(const f of v.files.values())assert.equal(f.mode,0o600);
  const mysql=parse(v.files.get('mysql.env').contents),runtime=parse(v.files.get('runtime.env').contents);
  assert.deepEqual(Object.keys(mysql),['MYSQL_DATABASE','MYSQL_USER','MYSQL_PASSWORD','MYSQL_ROOT_PASSWORD']);
  assert.deepEqual(Object.keys(runtime),['APP_KEY','DB_PASSWORD']);
  assert.equal(mysql.MYSQL_DATABASE,a.plan.namespace);
  assert.equal(mysql.MYSQL_USER,a.plan.namespace);
  assert.equal(mysql.MYSQL_PASSWORD,runtime.DB_PASSWORD);
  assert.match(mysql.MYSQL_PASSWORD,/^[a-f0-9]{64}$/);
  assert.match(mysql.MYSQL_ROOT_PASSWORD,/^[a-f0-9]{64}$/);
  assert.notEqual(mysql.MYSQL_PASSWORD,mysql.MYSQL_ROOT_PASSWORD);
  assert.equal(Buffer.from(runtime.APP_KEY.slice('base64:'.length),'base64').length,32);
  assert.notEqual(runtime.APP_KEY,parse(w.files.get('runtime.env').contents).APP_KEY);
  assert.notEqual(mysql.MYSQL_PASSWORD,parse(w.files.get('mysql.env').contents).MYSQL_PASSWORD);
  assert.notEqual(mysql.MYSQL_DATABASE,b.plan.namespace);
  for(const [name,file] of v.files)assert.equal(v.receipt.file_sha256[name],hash(file.contents));
  const publicText=JSON.stringify(v.receipt);
  for(const secret of [mysql.MYSQL_PASSWORD,mysql.MYSQL_ROOT_PASSWORD,runtime.APP_KEY,'central_db','proof@example.test'])assert.ok(!publicText.includes(secret));
  assert.equal(v.receipt.phase,'private-environment-prepared-only');
});
for(const [name,change,rebind=true] of [
  ['wrong purpose',f=>f.approval.purpose='production-preflight-v1'],
  ['wrong stage',f=>{f.approval.stage='start-db';f.permit.stage='start-db';}],
  ['stale approval',f=>{f.approval.issued_at-=121;f.permit.expires_at=f.approval.issued_at+120;}],
  ['unexpected approval field',f=>f.approval.command='rm'],
  ['missing layout digest',f=>{f.approval.layout_sha256=hash('other');f.permit.layout_sha256=f.approval.layout_sha256;}],
  ['foreign authority',f=>f.approval.authority={...f.approval.authority,database:'another'}],
  ['zero token hash',f=>f.approval.token_sha256='0'.repeat(64)],
  ['wrong approval pin',f=>f.permit.approval_sha256=hash('bad'),false],
  ['wrong receipt stage',f=>f.permit.stage='start-db'],
  ['inspection receipt',f=>f.permit.operation='inspect'],
  ['claim receipt',f=>f.permit.operation='claimed'],
  ['wrong receipt owner',f=>f.permit.namespace='hp_foreign'],
  ['wrong reviewed gateway hash',f=>{f.approval.gateway_config_sha256=hash('foreign');f.permit.gateway_config_sha256=f.approval.gateway_config_sha256;}],
  ['wrong receipt generation',f=>f.permit.generation++],
  ['wrong port',f=>f.permit.port=28080],
  ['expired receipt',f=>f.permit.expires_at=0],
  ['extra receipt field',f=>f.permit.secret='bad'],
  ['foreign fresh inventory',f=>f.inventory.tenant_id=id(99)],
  ['stale inventory',f=>f.inventory.issued_at=f.approval.issued_at-61],
  ['future inventory',f=>f.inventory.issued_at=f.approval.issued_at+1],
  ['stale generation',f=>f.inventory.generation--],
  ['resource collision',f=>f.inventory.vacant.storage=false],
  ['unexpected inventory vacancy',f=>f.inventory.vacant.extra=true],
  ['extra inventory field',f=>f.inventory.path='/tmp/foreign'],
  ['foreign inventory authority',f=>f.inventory.authority={...f.inventory.authority,target_host:'foreign.example.test'}],
  ['foreign plan',f=>f.plan={...f.plan,namespace:'hp_foreign'}],
]){
  test('refuses '+name,()=>{const f=fixture();change(f);if(rebind)repin(f);assert.throws(()=>prepare(f),/refused/);});
}
