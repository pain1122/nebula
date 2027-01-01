// Exact approved R2 panel artifact; test-only mounts in a fresh, network-none tmpfs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {hostname} from 'node:os';
import {createHash} from 'node:crypto';
import {cpSync,copyFileSync,mkdirSync,chmodSync,readdirSync,lstatSync,readFileSync,writeFileSync,existsSync,unlinkSync,symlinkSync} from 'node:fs';
import {fixture} from './production-private-environment.fixture.mjs';
import {describeLayout} from './production-resource-layout.mjs';
import {materializePrivateEnvironment} from './production-private-environment-writer.mjs';
import {materializePrivateArtifacts,verifyPrivateArtifacts} from './production-private-artifacts-writer.mjs';
const ROOT='/var/lib/checkupino',OWNERS=ROOT+'/owners',ART=ROOT+'/artifacts',PANEL=ART+'/panel';
const manifestHash='34c88d5df306da7f106039ff9e240c4cbba35a8ed947c9be3a177c84ab357874';
const hash=v=>createHash('sha256').update(v).digest('hex');
assert.equal(process.platform,'linux');assert.equal(hostname(),'cp-file-proof-local');
assert.equal(process.env.CHECKUPINO_LOCAL_NATIVE_FILE_PROOF,'on');assert.equal(process.geteuid(),0);
assert.deepEqual(readdirSync(ROOT),[]);assert.equal(lstatSync(ROOT).mode&0o777,0o700);
process.umask(0o077);
mkdirSync(OWNERS,{mode:0o700});mkdirSync(ART,{mode:0o700});
cpSync('/qualified-panel',PANEL,{recursive:true,dereference:false});
copyFileSync('/qualified-manifest',ART+'/panel.sha256');chmodSync(ART+'/panel.sha256',0o644);
function normalize(dir){
 chmodSync(dir,0o755);
 for(const n of readdirSync(dir)){const p=dir+'/'+n,s=lstatSync(p);if(s.isDirectory())normalize(p);else{assert.ok(s.isFile());chmodSync(p,0o644);}}
}
normalize(PANEL);
assert.equal(hash(readFileSync(ART+'/panel.sha256')),manifestHash);
const manifest=Object.fromEntries(readFileSync(ART+'/panel.sha256','utf8').trimEnd().split(/\r?\n/).map(line=>[line.slice(66),line.slice(0,64)]));
const owner=f=>OWNERS+'/'+f.plan.namespace;
const prepare=(n,expected=manifestHash)=>{const f=fixture(n,expected);materializePrivateEnvironment(f.plan,f.approval,f.permit,f.inventory);return f;};
const apply=f=>materializePrivateArtifacts(f.plan,f.approval,f.permit,f.inventory);
function noArtifacts(f){assert.deepEqual(readdirSync(owner(f)).sort(),['environment.receipt.json','mysql.env','runtime.env']);}
function exact(f,r){
 const dir=owner(f);
 assert.equal(r.phase,'private-artifacts-materialized-only');assert.equal(r.panel_files,925);assert.equal(r.panel_bytes,39226483);
 assert.equal(r.panel_manifest_sha256,manifestHash);assert.equal(r.gateway_config_sha256,f.permit.gateway_config_sha256);
 assert.equal(hash(readFileSync(dir+'/gateway.conf')),r.gateway_config_sha256);
 assert.equal(hash(readFileSync(dir+'/compose.json')),r.compose_sha256);
 assert.deepEqual(JSON.parse(readFileSync(dir+'/compose.json','utf8')),describeLayout(f.plan,f.approval.port).graph);
 assert.deepEqual(JSON.parse(readFileSync(dir+'/artifacts.receipt.json','utf8')),r);
 assert.equal(lstatSync(dir).mode&0o777,0o700);assert.equal(lstatSync(dir+'/gateway.conf').mode&0o777,0o644);
 assert.equal(lstatSync(dir+'/compose.json').mode&0o777,0o600);assert.equal(lstatSync(dir+'/panel').mode&0o777,0o755);
 for(const [name,h] of Object.entries(manifest)){
   const path=dir+'/panel/'+name,s=lstatSync(path);
   assert.ok(s.isFile()&&s.nlink===1&&(s.mode&0o777)===0o644);
   assert.equal(hash(readFileSync(path)),h,name);
 }
}
test('two complete exact independent copies of 925 approved assets, no changes to input',()=>{
 const a=prepare(1000),b=prepare(2000),r=apply(a),s=apply(b);exact(a,r);exact(b,s);
 assert.notEqual(lstatSync(owner(a)+'/panel/index.html').ino,lstatSync(owner(b)+'/panel/index.html').ino);
 assert.notEqual(r.gateway_config_sha256,s.gateway_config_sha256);
 assert.equal(hash(readFileSync(PANEL+'/index.html')),manifest['index.html']);
 assert.throws(()=>apply(a),/refused/);exact(a,r);exact(b,s);
});
test('tampered approved source and unexpected files fail before artifact creation',()=>{
 const a=prepare(3000),p=PANEL+'/index.html',original=readFileSync(p);
 writeFileSync(p,Buffer.from('tampered'));
 try{assert.throws(()=>apply(a),/refused/);noArtifacts(a);}
 finally{writeFileSync(p,original);}
 const b=prepare(4000);writeFileSync(PANEL+'/unexpected.txt','foreign',{mode:0o644});
 try{assert.throws(()=>apply(b),/refused/);noArtifacts(b);}
 finally{unlinkSync(PANEL+'/unexpected.txt');}
});
test('manifest mismatch and source symlink refused before artifact creation',()=>{
 const a=prepare(5000,hash('foreign'));assert.throws(()=>apply(a),/refused/);noArtifacts(a);
 const b=prepare(6000),p=PANEL+'/index.html',original=readFileSync(p);
 unlinkSync(p);symlinkSync('/qualified-manifest',p);
 try{assert.throws(()=>apply(b),/refused/);noArtifacts(b);}
 finally{unlinkSync(p);writeFileSync(p,original,{mode:0o644});chmodSync(p,0o644);}
});
test('tampered env receipt or partial artifact stage is never adopted',()=>{
 const a=prepare(7000);writeFileSync(owner(a)+'/runtime.env','tampered',{mode:0o600});
 assert.throws(()=>apply(a),/refused/);noArtifacts(a);
 const b=prepare(8000);mkdirSync(owner(b)+'/panel',{mode:0o700});writeFileSync(owner(b)+'/panel/sentinel','partial');
 assert.throws(()=>apply(b),/refused/);
 assert.equal(readFileSync(owner(b)+'/panel/sentinel','utf8'),'partial');assert.equal(existsSync(owner(b)+'/gateway.conf'),false);
});

test('refuse a fully rehashed manifest containing a non-panel PDF path',()=>{
 const m=ART+'/panel.sha256',before=readFileSync(m),file=PANEL+'/assets/forbidden.pdf',synthetic=Buffer.from('not a real PDF');
 writeFileSync(file,synthetic,{mode:0o644});chmodSync(file,0o644);
 const altered=Buffer.from(before.toString('utf8').trimEnd()+'\n'+hash(synthetic)+'  assets/forbidden.pdf\n');
 writeFileSync(m,altered);
 try{const a=prepare(9000,hash(altered));assert.throws(()=>apply(a),/refused/);noArtifacts(a);}
 finally{writeFileSync(m,before);unlinkSync(file);}
});test('independent stage readback rejects owner artifact/receipt tampering',()=>{
 const a=prepare(10000),r=apply(a),dir=owner(a);
 const check=()=>verifyPrivateArtifacts(a.plan,a.approval,a.permit,a.inventory);
 const proof=check();assert.equal(proof.operation,'verified');assert.equal(proof.stage,'materialize-private-files');
 assert.equal(proof.panel_files,925);assert.equal(proof.panel_bytes,39226483);
 assert.equal(proof.artifacts_receipt_sha256,hash(readFileSync(dir+'/artifacts.receipt.json')));
 exact(a,r);
 const index=dir+'/panel/index.html',original=readFileSync(index);
 writeFileSync(index,'tampered');try{assert.throws(check,/refused/);}finally{writeFileSync(index,original);}
 const rec=dir+'/artifacts.receipt.json',before=readFileSync(rec);
 writeFileSync(rec,JSON.stringify({...r,panel_files:924}));try{assert.throws(check,/refused/);}finally{writeFileSync(rec,before);}
 const envPath=dir+'/mysql.env',envRec=dir+'/environment.receipt.json',envOriginal=readFileSync(envPath),envReceiptOriginal=readFileSync(envRec);
 // Rehash the credential file but inject another owner's database. Semantic
 // verification must fail even when the locally stored file digest agrees.
 const bad=Buffer.from(envOriginal.toString('utf8').replace('MYSQL_DATABASE='+a.plan.namespace,'MYSQL_DATABASE=central_db'));
 const changed=JSON.parse(envReceiptOriginal);changed.file_sha256['mysql.env']=hash(bad);
 writeFileSync(envPath,bad);writeFileSync(envRec,JSON.stringify(changed));
 try{assert.throws(check,/refused/);}finally{writeFileSync(envPath,envOriginal);writeFileSync(envRec,envReceiptOriginal);}
 const second=check();assert.equal(second.artifacts_receipt_sha256,proof.artifacts_receipt_sha256);
 exact(a,r);
});
