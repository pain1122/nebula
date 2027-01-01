// Attended Linux host bridge for the already qualified private-file stage.
// No arbitrary commands/paths, no Docker socket in PHP, no automatic record/retry.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {constants,openSync,closeSync,unlinkSync,lstatSync,fstatSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {inspect} from './production-inventory.mjs';
import {describeLayout,planDigest} from './production-resource-layout.mjs';
import {validatePrivateStageBinding} from './production-private-environment.mjs';
import {materializePrivateEnvironment} from './production-private-environment-writer.mjs';
import {materializePrivateArtifacts,verifyPrivateArtifacts} from './production-private-artifacts-writer.mjs';
const HEX=/^[a-f0-9]{64}$/;
const hash=v=>createHash('sha256').update(v).digest('hex');
const requireMatch=v=>{if(!v)throw Error('Private-file host dispatch refused');};
const keys=(o,fields)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===fields.length&&fields.every(k=>Object.hasOwn(o,k));
const stamp=()=>Math.floor(Date.now()/1000);
function docker(args,input){
  return execFileSync('/usr/bin/docker',['--host','unix:///var/run/docker.sock',...args],{
    input,encoding:'utf8',timeout:15000,maxBuffer:65536,stdio:['pipe','pipe','pipe'],
    env:{PATH:'/usr/bin:/bin',HOME:'/nonexistent',LC_ALL:'C'},
  });
}
function lock(namespace,fn){
  requireMatch(process.platform==='linux'&&process.geteuid()===0&&/^hp_[a-f0-9]{28}$/.test(namespace));
  for(const path of ['/','/var','/var/lib','/var/lib/checkupino','/var/lib/checkupino/locks']){
    const s=lstatSync(path);requireMatch(s.isDirectory()&&s.uid===0&&(s.mode&0o022)===0);
    if(path.startsWith('/var/lib/checkupino'))requireMatch((s.mode&0o777)===0o700);
  }
  const dir=openSync('/var/lib/checkupino/locks',constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
  const path='/proc/self/fd/'+dir+'/'+namespace+'.private-files.lock';
  let fd;
  try{
    fd=openSync(path,constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW|constants.O_WRONLY,0o600);
    return fn();
  }finally{
    if(fd!==undefined){const a=fstatSync(fd),b=lstatSync(path);requireMatch(a.ino===b.ino&&a.dev===b.dev&&b.isFile()&&b.nlink===1&&b.uid===0&&(b.mode&0o777)===0o600);unlinkSync(path);closeSync(fd);}
    closeSync(dir);
  }
}
function receiptShape(receipt,approval,operation,generation){
  requireMatch(receipt&&receipt.operation===operation&&receipt.stage===approval.stage&&receipt.generation===generation&&receipt.expires_at===approval.issued_at+120
    &&receipt.approval_sha256===planDigest(approval));
  for(const key of ['run_id','tenant_id','namespace','plan_sha256','layout_sha256','inventory_sha256','gateway_config_sha256','port'])requireMatch(receipt[key]===approval[key]);
}
function freshInventory(approved,actual,generation){
  const now=stamp();requireMatch(Number.isSafeInteger(actual.issued_at)&&actual.issued_at<=now&&now-actual.issued_at<60&&actual.generation===generation);
  requireMatch(planDigest({...actual,issued_at:approved.issued_at,generation:approved.generation})===planDigest(approved));
}
export function dispatchPrivateFiles(input,pin,ops){
  requireMatch(keys(input,['app','db','plan','approval','inventory','token']));
  const {app,db,plan,approval,inventory,token}=input;
  const layout=describeLayout(plan,approval.port),now=stamp();
  requireMatch([app,db,pin,token].every(v=>typeof v==='string'&&HEX.test(v))&&app!==db
    &&pin===planDigest(approval)&&hash(token)===approval.token_sha256&&approval.inventory_sha256===planDigest(inventory)
    &&approval.generation===inventory.generation&&Number.isSafeInteger(approval.issued_at)&&approval.issued_at<=now&&now<approval.issued_at+120
    &&Number.isSafeInteger(inventory.issued_at)&&inventory.issued_at<=approval.issued_at&&inventory.issued_at>=approval.issued_at-60);
  const inspectInput={app,db,run:layout.run_id,tenant:layout.tenant_id,plan:layout.plan_sha256,worker:inventory.worker_id,
    token_sha256:inventory.token_sha256,descriptor_sha256:plan.authority.descriptor_sha256};
  return ops.lock(layout.namespace,()=>{
    freshInventory(inventory,ops.inspect(inspectInput),approval.generation);
    const claim=ops.lease('claim',{approval,token},pin,app);
    receiptShape(claim,approval,'claimed',approval.generation+1);
    freshInventory(inventory,ops.inspect(inspectInput),approval.generation+1);
    const permit=ops.lease('authorize',{approval,token},pin,app);
    receiptShape(permit,approval,'authorized',approval.generation+2);
    validatePrivateStageBinding(plan,approval,permit,inventory);
    ops.environment(plan,approval,permit,inventory);
    ops.artifacts(plan,approval,permit,inventory);
    const proof=ops.verify(plan,approval,permit,inventory);
    // Only independent, exact readback is returned for a separate central record pin.
    requireMatch(proof.operation==='verified'&&proof.run_id===layout.run_id&&proof.plan_sha256===layout.plan_sha256
      &&proof.approval_sha256===pin&&proof.generation===permit.generation);
    return proof;
  });
}
function lease(action,body,pin,app){
  const out=docker(['exec','-i','-u','www-data','-w','/var/www',
    '-e','CHECKUPINO_PRODUCTION_EXECUTION_LEASE=true','-e','CHECKUPINO_EXECUTION_APPROVAL_SHA256='+pin,
    app,'php','artisan','hospital:production-execution-lease',action],JSON.stringify(body)+'\n');
  return JSON.parse(out.trim());
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{
    requireMatch(process.argv.length===2&&process.platform==='linux'&&process.geteuid()===0);
    const pin=process.env.CHECKUPINO_HOST_EXECUTION_APPROVAL_SHA256;
    const chunks=[];let length=0;
    for await(const b of process.stdin){length+=b.length;requireMatch(length<=65536);chunks.push(b);}
    const proof=dispatchPrivateFiles(JSON.parse(Buffer.concat(chunks).toString('utf8')),pin,{
      lock,inspect,lease,environment:materializePrivateEnvironment,artifacts:materializePrivateArtifacts,verify:verifyPrivateArtifacts,
    });
    console.log(JSON.stringify(proof));
  }catch{console.error('Private-file dispatch refused or incomplete; reconcile exact lease and owner evidence before retry.');process.exitCode=1;}
}
