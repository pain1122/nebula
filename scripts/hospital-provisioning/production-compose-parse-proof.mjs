// Parse only: never resolve secret env files, contact a registry or create resources.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fixture} from './production-private-environment.fixture.mjs';
import {describeLayout} from './production-resource-layout.mjs';

const parsed=[];
for(const n of [12000,13000]){
  const f=fixture(n),l=describeLayout(f.plan,28101+(n===13000?1:0));
  const j=JSON.parse(execFileSync('docker',['compose','-f','-','--profile','private-routing','config',
    '--no-interpolate','--no-env-resolution','--no-path-resolution','--format','json'],
    {input:JSON.stringify(l.graph),encoding:'utf8',timeout:20000}));
  assert.equal(j.name,l.namespace);
  assert.deepEqual(Object.keys(j.services).sort(),['app','database','gateway','redis']);
  for(const n of ['app','database','redis']){
    assert.equal(j.services[n].ports,undefined);
    assert.deepEqual(Object.keys(j.services[n].networks),['private']);
  }
  assert.equal(j.networks.private.internal,true);
  assert.equal(j.networks.private.name,l.namespace+'_private');
  assert.equal(j.networks.edge.name,l.namespace+'_edge');
  const gw=j.services.gateway;assert.deepEqual(Object.keys(gw.networks).sort(),['edge','private']);
  assert.deepEqual(gw.profiles,['private-routing']);
  assert.equal(gw.ports.length,1);assert.equal(gw.ports[0].host_ip,'127.0.0.1');assert.equal(gw.ports[0].published,String(l.graph.services.gateway.ports[0].published));assert.equal(gw.ports[0].target,80);
  for(const mount of gw.volumes.filter(x=>x.type==='bind')){
    assert.ok(mount.source.startsWith(l.owner_root+'/')&&mount.read_only&&mount.bind.create_host_path===false);
  }
  assert.ok(gw.volumes.some(v=>v.source==='storage'&&v.read_only));
  assert.equal(j.services.app.environment.DB_DATABASE,l.namespace);
  assert.equal(j.services.app.environment.DB_USERNAME,l.namespace);
  assert.equal(j.services.app.environment.APP_ENV,'production');
  for(const key of ['CHECKUPINO_PRODUCTION_PLAN_ONLY','CHECKUPINO_PRODUCTION_PREFLIGHT','CHECKUPINO_PRODUCTION_EXECUTION_LEASE',
    'CHECKUPINO_PRODUCTION_PRIVATE_FILES_RECEIPT','ARTICLE_SHARED_CATALOG_ENABLED','EDITORIAL_PDF_ENABLED','PATIENT_ACCESS_SHORT_LINKS_ENABLED','RUN_MIGRATIONS'])assert.equal(j.services.app.environment[key],'false');
  for(const key of ['DB_PASSWORD','APP_KEY','MYSQL_ROOT_PASSWORD'])assert.equal(j.services.app.environment[key],undefined);
  assert.ok(!JSON.stringify(j).includes('/var/run/docker.sock'));
  for(const s of Object.values(j.services))assert.match(s.image,/^sha256:[a-f0-9]{64}$/);
  parsed.push(j);
}
for(const key of ['private','edge'])assert.notEqual(parsed[0].networks[key].name,parsed[1].networks[key].name);
for(const key of ['storage','database','redis'])assert.notEqual(parsed[0].volumes[key].name,parsed[1].volumes[key].name);
console.log('PASS two owner Compose parse-only graphs; no services created');
