// Disposable integration bridge only. Fixed production-shaped tmpfs must be empty.
import assert from 'node:assert/strict';
import {hostname} from 'node:os';
import {mkdirSync,readdirSync,readFileSync,lstatSync,cpSync,copyFileSync,chmodSync} from 'node:fs';
import {planDigest} from '../hospital-provisioning/production-resource-layout.mjs';
import {materializePrivateArtifacts,verifyPrivateArtifacts,verifyRecordedArtifacts} from '../hospital-provisioning/production-private-artifacts-writer.mjs';
import {createHash} from 'node:crypto';
import {materializePrivateEnvironment} from '../hospital-provisioning/production-private-environment-writer.mjs';
assert.equal(process.platform,'linux');assert.equal(hostname(),'cp-file-proof-local');
assert.equal(process.env.CHECKUPINO_LOCAL_NATIVE_FILE_PROOF,'on');assert.equal(process.geteuid(),0);
const root='/var/lib/checkupino';
assert.deepEqual(readdirSync(root),[]);assert.equal(lstatSync(root).mode&0o777,0o700);
mkdirSync(root+'/owners',{mode:0o700});
let text='';
for await(const chunk of process.stdin){text+=chunk;assert.ok(text.length<=32768);}
const {plan,approval,permit,inventory}=JSON.parse(text);
const proof=materializePrivateEnvironment(plan,approval,permit,inventory);
const dir=root+'/owners/'+proof.namespace;
assert.deepEqual(readdirSync(dir).sort(),['environment.receipt.json','mysql.env','runtime.env']);
for(const [name,hash] of Object.entries(proof.file_sha256)){
 const file=dir+'/'+name,s=lstatSync(file);assert.ok(s.isFile()&&s.nlink===1);assert.equal(s.mode&0o777,0o600);
 assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'),hash);
}
assert.deepEqual(JSON.parse(readFileSync(dir+'/environment.receipt.json','utf8')),proof);
// Cannot write a second set of credentials with the same permit.
assert.throws(()=>materializePrivateEnvironment(plan,approval,permit,inventory),/refused/);
if(process.env.CHECKUPINO_LOCAL_NATIVE_ARTIFACT_PROOF==='on'){
 const artifacts=root+'/artifacts';mkdirSync(artifacts,{mode:0o700});
 cpSync('/qualified-panel',artifacts+'/panel',{recursive:true,dereference:false});
 copyFileSync('/qualified-manifest',artifacts+'/panel.sha256');chmodSync(artifacts+'/panel.sha256',0o644);
 function normalize(path){chmodSync(path,0o755);for(const n of readdirSync(path)){const p=path+'/'+n,s=lstatSync(p);if(s.isDirectory())normalize(p);else{assert.ok(s.isFile());chmodSync(p,0o644);}}}
 normalize(artifacts+'/panel');
 const receipt=materializePrivateArtifacts(plan,approval,permit,inventory);
 assert.equal(receipt.panel_files,925);const panelPins={"34c88d5df306da7f106039ff9e240c4cbba35a8ed947c9be3a177c84ab357874":39226483,"3299c5bc2e710d8238bff744f7bdc8186c6407bfed8ee03ce1ab7b1bc019f150":39233090};assert.ok(Object.hasOwn(panelPins,plan.authority.panel_manifest_sha256));assert.equal(receipt.panel_bytes,panelPins[plan.authority.panel_manifest_sha256]);
 assert.throws(()=>materializePrivateArtifacts(plan,approval,permit,inventory),/refused/);
 const verification=verifyPrivateArtifacts(plan,approval,permit,inventory);
 const pin=planDigest(verification),clock=Date.now;
 try{
   Date.now=()=>1000*(permit.expires_at+30);
   assert.throws(()=>verifyPrivateArtifacts(plan,approval,permit,inventory));
   assert.equal(verifyRecordedArtifacts(plan,verification,pin).namespace,permit.namespace);
   assert.throws(()=>verifyRecordedArtifacts(plan,{...verification,port:28199},pin));
   const altered={...verification,compose_sha256:'0'.repeat(64)};
   assert.throws(()=>verifyRecordedArtifacts(plan,altered,planDigest(altered)));
 }finally{Date.now=clock;}
 console.log(JSON.stringify({environment:proof,artifacts:receipt,verification}));
}else console.log(JSON.stringify(proof));
