// This proof deliberately uses the fixed Linux production-shaped path, ONLY
// inside a network-none disposable container with a fresh tmpfs there.
import test from 'node:test';
import assert from 'node:assert/strict';
import {hostname} from 'node:os';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {mkdirSync,writeFileSync,readFileSync,lstatSync,readdirSync,symlinkSync,renameSync,unlinkSync,chmodSync,existsSync} from 'node:fs';
import {fixture} from './production-private-environment.fixture.mjs';
import {materializePrivateEnvironment} from './production-private-environment-writer.mjs';
const ROOT='/var/lib/checkupino',OWNERS=ROOT+'/owners';
assert.equal(process.platform,'linux');assert.equal(hostname(),'cp-file-proof-local');
assert.equal(process.env.CHECKUPINO_LOCAL_NATIVE_FILE_PROOF,'on');assert.equal(process.geteuid(),0);
assert.deepEqual(readdirSync(ROOT),[]);assert.equal(lstatSync(ROOT).mode&0o777,0o700);
mkdirSync(OWNERS,{mode:0o700});
const hash=v=>createHash('sha256').update(v).digest('hex');
const write=f=>materializePrivateEnvironment(f.plan,f.approval,f.permit,f.inventory);
const path=f=>OWNERS+'/'+f.plan.namespace;
const bytes=(f,n)=>readFileSync(path(f)+'/'+n);
function verify(f,receipt){
  assert.equal(receipt.phase,'private-environment-materialized-only');
  assert.equal(receipt.namespace,f.plan.namespace);
  assert.equal(lstatSync(path(f)).mode&0o777,0o700);
  assert.deepEqual(readdirSync(path(f)).sort(),['environment.receipt.json','mysql.env','runtime.env']);
  for(const n of ['mysql.env','runtime.env','environment.receipt.json']){
    const s=lstatSync(path(f)+'/'+n);
    assert.ok(s.isFile()&&s.uid===0&&s.nlink===1);
    assert.equal(s.mode&0o777,0o600);
  }
  for(const n of ['mysql.env','runtime.env'])assert.equal(receipt.file_sha256[n],hash(bytes(f,n)));
  assert.deepEqual(JSON.parse(bytes(f,'environment.receipt.json')),receipt);
  assert.ok(!JSON.stringify(receipt).includes('MYSQL_PASSWORD='));
}
test('two new owners, exact readonly evidence and duplicate refusal',()=>{
  const a=fixture(100),b=fixture(200);
  const r=write(a),s=write(b);verify(a,r);verify(b,s);
  assert.notEqual(hash(bytes(a,'runtime.env')),hash(bytes(b,'runtime.env')));
  assert.notEqual(hash(bytes(a,'mysql.env')),hash(bytes(b,'mysql.env')));
  assert.throws(()=>write(a),/refused/);verify(a,r);verify(b,s);
});
test('refuse foreign symlink without following or modifying the target',()=>{
  const a=fixture(300),foreign=ROOT+'/foreign';
  mkdirSync(foreign,{mode:0o700});writeFileSync(foreign+'/sentinel','foreign',{mode:0o600});
  symlinkSync(foreign,path(a),'dir');
  assert.throws(()=>write(a),/refused/);
  assert.ok(lstatSync(path(a)).isSymbolicLink());
  assert.deepEqual(readdirSync(foreign),['sentinel']);
  assert.equal(readFileSync(foreign+'/sentinel','utf8'),'foreign');
});
test('refuse partial previous owner directory; never adopt or clean it',()=>{
  const a=fixture(400);mkdirSync(path(a),{mode:0o700});
  writeFileSync(path(a)+'/mysql.env','partial',{mode:0o600});
  assert.throws(()=>write(a),/refused/);
  assert.deepEqual(readdirSync(path(a)),['mysql.env']);
  assert.equal(readFileSync(path(a)+'/mysql.env','utf8'),'partial');
});
test('unsafe parent permissions and parent symlink refused',()=>{
  const a=fixture(500);
  chmodSync(OWNERS,0o777);
  try{assert.throws(()=>write(a),/refused/);assert.equal(existsSync(path(a)),false);}
  finally{chmodSync(OWNERS,0o700);}
  renameSync(OWNERS,ROOT+'/owners.saved');symlinkSync(ROOT+'/foreign',OWNERS,'dir');
  try{assert.throws(()=>write(a),/refused/);assert.deepEqual(readdirSync(ROOT+'/foreign'),['sentinel']);}
  finally{unlinkSync(OWNERS);renameSync(ROOT+'/owners.saved',OWNERS);}
});
test('invalid or stale permit refused before creating a directory',()=>{
  const a=fixture(600);a.permit.expires_at=0;
  assert.throws(()=>write(a),/refused/);assert.equal(existsSync(path(a)),false);
  const b=fixture(700);b.permit.operation='claimed';
  assert.throws(()=>write(b),/refused/);assert.equal(existsSync(path(b)),false);
});
test('two Linux processes race for exactly one filesystem namespace',async()=>{
  const a=fixture(800),mod=new URL('./production-private-environment-writer.mjs',import.meta.url).href;
  const code=`import {materializePrivateEnvironment as write} from ${JSON.stringify(mod)};
  let data='';for await(const chunk of process.stdin)data+=chunk;
  const f=JSON.parse(data);
  try {console.log(JSON.stringify({status:201,receipt:write(f.plan,f.approval,f.permit,f.inventory)}));}
  catch{console.log(JSON.stringify({status:409}));}`;
  function worker(){
    return new Promise((resolve,reject)=>{
      const cp=spawn(process.execPath,['--input-type=module','-e',code],{stdio:['pipe','pipe','pipe']});
      let out='',err='';
      cp.stdout.on('data',x=>out+=x);cp.stderr.on('data',x=>err+=x);
      cp.on('error',reject);cp.on('close',rc=>{try{assert.equal(rc,0,err);resolve(JSON.parse(out));}catch(e){reject(e);}});
      cp.stdin.end(JSON.stringify(a));
    });
  }
  const r=await Promise.all([worker(),worker()]);assert.deepEqual(r.map(x=>x.status).sort(),[201,409]);
  verify(a,r.find(x=>x.status===201).receipt);
});
