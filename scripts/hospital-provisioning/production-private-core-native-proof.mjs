// Disposable, memory-bounded native core isolation proof. No production worker,
// no live plan, no app/gateway/port/public route/central grants created.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomBytes,randomInt} from 'node:crypto';
import {fixture} from './production-private-environment.fixture.mjs';
import {describeLayout} from './production-resource-layout.mjs';
import {preparePrivateEnvironment} from './production-private-environment.mjs';
const mysql='7dcddc01f13bab2f15cde676d44d01f61fc9f99fe7785e86196dfc07d358ae2b';
const redis='e7723ff73d963f5cc6d9c4643ea3d989527a402a319239054e9472a7fb9219a2';
const node='sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e';
const proof='cp-core-proof-'+randomBytes(6).toString('hex');
const run=(args,env=process.env)=>execFileSync('docker',args,{encoding:'utf8',env,timeout:30000,stdio:['ignore','pipe','pipe']}).trim();
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const created={containers:[],networks:[],volumes:[]};
function absent(kind,id){try{run([kind,'inspect',id]);return false;}catch(e){return e.status===1;}}
const labelArgs=labels=>Object.entries({...labels,proof}).flatMap(([k,v])=>['--label',k+'='+v]);
const parse=b=>Object.fromEntries(b.toString('utf8').trimEnd().split('\n').map(s=>{const n=s.indexOf('=');return [s.slice(0,n),s.slice(n+1)];}));
function create(f){
  const l=describeLayout(f.plan,f.approval.port),g=l.graph,network=g.networks.private.name;
  const files=preparePrivateEnvironment(f.plan,f.approval,f.permit,f.inventory).files;
  const secrets=parse(files.get('mysql.env').contents);
  for(const v of files.values())v.contents.fill(0);
  assert.ok(absent('network',network));
  const nid=run(['network','create','--internal',...labelArgs(g.networks.private.labels),network]);
  created.networks.push(nid);
  for(const v of Object.values(g.volumes)){
    assert.ok(absent('volume',v.name));
    assert.equal(run(['volume','create',...labelArgs(v.labels),v.name]),v.name);created.volumes.push(v.name);
  }
  const env={...process.env,...secrets};
  const db=g.services.database,cache=g.services.redis;
  for(const service of [db,cache])assert.ok(absent('container',service.container_name));
  const dbId=run(['run','-d','--pull','never','--network',network,'--network-alias','database','--hostname','database',
    '--name',db.container_name,...labelArgs(db.labels),'--memory','640m','--memory-swap','640m',
    '-v',g.volumes.database.name+':/var/lib/mysql',...Object.keys(secrets).flatMap(k=>['-e',k]),db.image,'--innodb-buffer-pool-size=64M','--skip-log-bin'],env);
  created.containers.push(dbId);
  const redisId=run(['run','-d','--pull','never','--network',network,'--network-alias','redis','--hostname','redis',
    '--name',cache.container_name,...labelArgs(cache.labels),'--memory','128m','--memory-swap','128m','-v',g.volumes.redis.name+':/data',cache.image,'redis-server','--appendonly','yes']);
  created.containers.push(redisId);
  return {l,g,network,dbId,redisId,secrets};
}
const query=(o,sql)=>run(['exec',o.dbId,'sh','-ec','MYSQL_PWD="$MYSQL_PASSWORD" mysql -u "$MYSQL_USER" "$MYSQL_DATABASE" -Nse "$1"','sh',sql]);
async function ready(o){
  for(let i=0;i<60;i++){try{if(query(o,'SELECT 1')==='1'&&run(['exec',o.redisId,'redis-cli','PING'])==='PONG')return;}catch{}await delay(1000);}
  throw Error('Core readiness timeout');
}
function ip(id,network){return JSON.parse(run(['inspect','--format','{{json .NetworkSettings.Networks}}',id]))[network].IPAddress;}
const probe=`import assert from 'node:assert/strict';import net from 'node:net';import dns from 'node:dns/promises';
const [dbOther,redisOther,dbName,redisName]=process.argv.slice(1);
const connected=(host,port)=>new Promise(resolve=>{const s=net.connect({host,port});let done=false;const finish=v=>{if(!done){done=true;s.destroy();resolve(v);}};s.on('connect',()=>finish(true));s.on('error',()=>finish(false));s.setTimeout(1000,()=>finish(false));});
assert.ok(await connected('database',3306));assert.ok(await connected('redis',6379));
for(const name of [dbName,redisName])await assert.rejects(dns.lookup(name));
assert.equal(await connected(dbOther,3306),false);assert.equal(await connected(redisOther,6379),false);
console.log('PASS private network positive/foreign negative');`;
function proveNetwork(a,b){
 assert.equal(run(['run','--rm','--pull','never','--network',a.network,'--read-only','--entrypoint','node',node,'--input-type=module','-e',probe,
   ip(b.dbId,b.network),ip(b.redisId,b.network),b.g.services.database.container_name,b.g.services.redis.container_name]),'PASS private network positive/foreign negative');
}
function coreMarker(o){
  const ns=o.l.namespace;
  query(o,"CREATE TABLE isolation_probe (marker VARCHAR(64) PRIMARY KEY); INSERT INTO isolation_probe VALUES ('"+ns+"')");
  assert.equal(run(['exec',o.redisId,'redis-cli','SET','owner-marker',ns]),'OK');
}
function verify(o){
  assert.equal(query(o,'SELECT marker FROM isolation_probe'),o.l.namespace);
  assert.equal(run(['exec',o.redisId,'redis-cli','GET','owner-marker']),o.l.namespace);
  for(const id of [o.dbId,o.redisId]){
    const networks=JSON.parse(run(['inspect','--format','{{json .NetworkSettings.Networks}}',id]));
    assert.deepEqual(Object.keys(networks),[o.network]);
    const ports=JSON.parse(run(['inspect','--format','{{json .HostConfig.PortBindings}}',id]));
    assert.ok(ports===null||Object.keys(ports).length===0);
  }
}
function wrongCredentials(a,b){
 const env={...process.env,PROOF_OTHER_USER:b.secrets.MYSQL_USER,PROOF_OTHER_PASSWORD:b.secrets.MYSQL_PASSWORD,PROOF_OTHER_DB:b.secrets.MYSQL_DATABASE};
 try{run(['exec','-e','PROOF_OTHER_USER','-e','PROOF_OTHER_PASSWORD','-e','PROOF_OTHER_DB',a.dbId,'sh','-ec',
   'MYSQL_PWD="$PROOF_OTHER_PASSWORD" mysql -u "$PROOF_OTHER_USER" "$PROOF_OTHER_DB" -Nse "SELECT 1"'],env);}
 catch(e){assert.ok(String(e.stderr).includes('Access denied'));return;}
 throw Error('Foreign DB credential admitted');
}
try{
 const seed=randomInt(100000,900000),a=create(fixture(seed,undefined,{mysql,redis})),b=create(fixture(seed+10,undefined,{mysql,redis}));
 assert.notEqual(a.secrets.MYSQL_PASSWORD,b.secrets.MYSQL_PASSWORD);
 await ready(a);await ready(b);
 coreMarker(a);coreMarker(b);verify(a);verify(b);wrongCredentials(a,b);wrongCredentials(b,a);proveNetwork(a,b);proveNetwork(b,a);
 // Both core resources persist only their own synthetic records over an orderly restart.
 for(const o of [a,b]){run(['restart','-t','10',o.dbId,o.redisId]);await ready(o);verify(o);}
 console.log('PASS two private MySQL/Redis cores: own data persistent, foreign credentials/network refused, no ports');
}finally{
 for(const id of created.containers.reverse()){
   assert.equal(run(['inspect','--format','{{index .Config.Labels "proof"}}',id]),proof);run(['rm','-f','-v',id]);
 }
 for(const id of created.networks.reverse()){
   assert.equal(run(['network','inspect','--format','{{index .Labels "proof"}}',id]),proof);run(['network','rm',id]);
 }
 for(const name of created.volumes.reverse()){
   assert.equal(run(['volume','inspect','--format','{{index .Labels "proof"}}',name]),proof);run(['volume','rm',name]);
 }
 console.log('Removed only owned synthetic core resources');
}
