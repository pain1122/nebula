import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildLayout,planDigest} from './production-resource-layout.mjs';
const h=x=>createHash('sha256').update(x).digest('hex');
const id=n=>'01m'+String(n).padStart(23,'0');
function fixture(){
  const run=id(1),tenant=id(2),suffix=h('production:v3:'+run+':'+tenant).slice(0,28),ns='hp_'+suffix;
  const a={deployment_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',engine_id_sha256:h('engine'),app_hostname:'central-app',app_name:'Proof',
    central_host:'central.example.test',database:'central_db',mysql_hostname:'central-db',server_uuid:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    projection_schema:'central_catalog',target_host:'hospital.central.example.test',app_image_sha256:h('app'),gateway_image_sha256:h('gateway'),
    panel_manifest_sha256:h('panel'),mysql_image_sha256:h('mysql'),redis_image_sha256:h('redis'),operator_email_sha256:h('operator'),
    ledger_sha256:h('ledger'),descriptor_sha256:h('descriptor'),site:'marketplace'};
  const plan={installation:'production',version:3,authority:a,actor:id(4),operator:{first_name:'Proof',last_name:'Only',email:'proof@example.test'},
    domain:a.target_host,idempotency_key:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',appearance_sha256:h('appearance'),hospital_details_sha256:h('details'),
    run_id:run,tenant_id:tenant,hospital_id:id(3),request_sha256:h('request'),namespace:ns,database:ns,database_user:ns,storage:ns+'_storage',
    cache:ns+'_redis',app_key_slot:ns+'_app',catalog_reader:'cr_'+suffix,media_grant_slot:ns+'_media'};
  const receipt={run_id:run,plan_sha256:planDigest(plan),namespace:ns,tenant_id:tenant,operation:'inspect',expires_at:Math.floor(Date.now()/1000)+60};
  return {plan,receipt};
}
test('layout contains no commands or secrets, only separate owned services',()=>{
  const {plan,receipt}=fixture(),v=buildLayout(plan,receipt,28101);
  assert.equal(v.phase,'layout-only');
  const g=v.graph;assert.deepEqual(Object.keys(g.services),['database','redis','app','gateway']);
  assert.deepEqual(g.services.database.networks,['private']);assert.deepEqual(g.services.redis.networks,['private']);
  assert.ok(g.networks.private.internal);assert.deepEqual(g.services.gateway.profiles,['private-routing']);
  for(const s of ['database','redis','app'])assert.equal(g.services[s].ports,undefined);
  assert.equal(g.services.gateway.ports[0].host_ip,'127.0.0.1');
  assert.equal(g.services.gateway.ports[0].published,'28101');
  assert.equal(g.services.app.environment.APP_URL,'https://'+plan.domain);
  assert.equal(g.services.app.environment.DB_DATABASE,plan.namespace);
  assert.equal(g.services.app.environment.SESSION_DOMAIN,'null');
  assert.equal(g.services.app.environment.SESSION_SECURE_COOKIE,'true');
  for(const k of ['CHECKUPINO_PRODUCTION_PLAN_ONLY','CHECKUPINO_PRODUCTION_PREFLIGHT','ARTICLE_SHARED_CATALOG_ENABLED','EDITORIAL_PDF_ENABLED','PATIENT_ACCESS_SHORT_LINKS_ENABLED','RUN_MIGRATIONS'])assert.equal(g.services.app.environment[k],'false');
  for(const k of ['APP_KEY','DB_PASSWORD','MYSQL_ROOT_PASSWORD','ARTICLE_SHARED_MEDIA_TOKEN'])assert.equal(g.services.app.environment[k],undefined);
  for(const s of Object.values(g.services))assert.ok(s.image.startsWith('sha256:')&&s.labels['io.checkupino.tenant']===plan.tenant_id);
  for(const mount of g.services.gateway.volumes.filter(x=>typeof x==='object'))assert.ok(mount.source.startsWith(v.owner_root+'/')&&mount.read_only&&mount.bind.create_host_path===false);
  assert.ok(!JSON.stringify(g).includes('/var/run/docker.sock'));
  assert.ok(!JSON.stringify(g).includes('proof@example.test'));
  assert.notEqual(g.volumes.database.name,g.volumes.storage.name);
});
for (const [name,change,port=28101] of [
  ['local mode',p=>p.installation='local'],
  ['wrong namespace',p=>p.namespace='hp_foreign'],
  ['wrong database',p=>p.database=p.authority.database],
  ['wrong host',p=>p.domain='other.example.test'],
  ['bad image',p=>p.authority.app_image_sha256='latest'],
  ['unexpected option',p=>p.extra='arbitrary'],
  ['arbitrary path',p=>p.storage='/etc'],
  ['public port',p=>{},80],
  ['main gateway port',p=>{},28080],
]){
 test('refuse '+name,()=>{const {plan,receipt}=fixture();change(plan);receipt.plan_sha256=planDigest(plan);assert.throws(()=>buildLayout(plan,receipt,port),/refused/);});
}
for (const [name,change] of [
 ['expired',r=>r.expires_at=Math.floor(Date.now()/1000)-1],
 ['claim not inspect',r=>r.operation='claim'],
 ['wrong tenant',r=>r.tenant_id=id(9)],
 ['wrong digest',r=>r.plan_sha256=h('bad')],
 ['extra receipt field',r=>r.command='untrusted'],
]){
 test('refuse receipt '+name,()=>{const {plan,receipt}=fixture();change(receipt);assert.throws(()=>buildLayout(plan,receipt,28101),/refused/);});
}
