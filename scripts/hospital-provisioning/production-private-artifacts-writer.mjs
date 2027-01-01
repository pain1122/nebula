// Linux-only private artifact primitive, still no CLI or actual host installer.
// Uses the same one-use stage binding and exact private environment receipt.
// Fixed roots only; exclusive owner-local writes; no adoption or automatic cleanup.
import {constants as C,closeSync,fchmodSync,fstatSync,fsyncSync,lstatSync,mkdirSync,openSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {validatePrivateStageBinding} from './production-private-environment.mjs';
import {renderPrivateGateway} from './production-private-gateway.mjs';
import {describeLayout,planDigest} from './production-resource-layout.mjs';
const ROOT='/var/lib/checkupino',MAX_BYTES=256*1024*1024,MAX_FILES=4096;
const flags=C.O_RDONLY|C.O_DIRECTORY|C.O_NOFOLLOW;
const fail=()=>{throw Error('Private artifact write refused');};
const required=v=>{if(!v)fail();};
const hash=b=>createHash('sha256').update(b).digest('hex');
const fdPath=fd=>'/proc/self/fd/'+fd;
const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino;
const mode=s=>s.mode&0o777;
const current=p=>required(Math.floor(Date.now()/1000)<p.expires_at);
function directory(path,uid,exactMode){
  const a=lstatSync(path);required(a.isDirectory()&&a.uid===uid&&(a.mode&0o022)===0&&(exactMode===undefined||mode(a)===exactMode));
  const fd=openSync(path,flags);
  try{const b=fstatSync(fd);required(same(a,b)&&b.isDirectory()&&b.uid===uid&&(b.mode&0o022)===0&&(exactMode===undefined||mode(b)===exactMode));return fd;}
  catch(e){closeSync(fd);throw e;}
}
function readExact(dir,name,uid,max,exactMode){
  const fd=openSync(fdPath(dir)+'/'+name,C.O_RDONLY|C.O_NOFOLLOW);
  try{const s=fstatSync(fd);required(s.isFile()&&s.uid===uid&&s.nlink===1&&s.size<=max&&(s.mode&0o022)===0&&(exactMode===undefined||mode(s)===exactMode));
    const b=readFileSync(fd);required(b.length===s.size);return b;
  }finally{closeSync(fd);}
}
function writeExact(dir,name,bytes,uid,fileMode){
  const fd=openSync(fdPath(dir)+'/'+name,C.O_WRONLY|C.O_CREAT|C.O_EXCL|C.O_NOFOLLOW,fileMode);
  let written;
  try{fchmodSync(fd,fileMode);writeFileSync(fd,bytes);fsyncSync(fd);written=fstatSync(fd);
    required(written.isFile()&&written.uid===uid&&written.nlink===1&&mode(written)===fileMode&&written.size===bytes.length);
  }finally{closeSync(fd);}
  const rf=openSync(fdPath(dir)+'/'+name,C.O_RDONLY|C.O_NOFOLLOW);
  try{const s=fstatSync(rf);required(same(s,written)&&s.nlink===1&&mode(s)===fileMode&&s.size===bytes.length&&hash(readFileSync(rf))===hash(bytes));}
  finally{closeSync(rf);}
}
function safeSegment(s){return typeof s==='string'&&/^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(s)&&s.length<=255;}
function allowedPanelPath(path){
  const parts=path.split('/');
  if(parts.length===1)return ['index.html','favicon.ico','logo192.png','logo512.png','manifest.json','robots.txt','THIRD_PARTY_NOTICES.txt'].includes(path);
  if(parts[0]==='third-party-notices')return /\.txt$/i.test(path);
  if(parts[0]==='pdfjs-assets'&&/^LICENSE(?:_[A-Z0-9_]+)?$/.test(parts.at(-1)))return true;
  return ['assets','pdfjs-assets'].includes(parts[0])&&/\.(?:bcmap|css|gif|icc|ico|jpg|jpeg|js|pfb|png|svg|ttf|txt|wasm|woff2)$/i.test(path);
}
function manifest(raw,expected){
  required(hash(raw)===expected&&raw.length>0&&raw.length<=1048576);
  const text=raw.toString('utf8');required(Buffer.from(text,'utf8').equals(raw));
  const entries=new Map(),folded=new Set();
  for(const line of text.trimEnd().split(/\r?\n/)){
    const m=/^([a-f0-9]{64})  ([A-Za-z0-9._/-]+)$/.exec(line);
    required(m&&m[2].length<=512&&m[2].split('/').every(safeSegment)&&allowedPanelPath(m[2])&&!folded.has(m[2].toLowerCase()));
    entries.set(m[2],m[1]);folded.add(m[2].toLowerCase());
  }
  required(entries.has('index.html')&&entries.size<=MAX_FILES);
  return entries;
}
// Walk only open directory handles, rejecting every unlisted file, symlink and
// empty unrelated directory. Stream one bounded file at a time and verify the
// content again at the write boundary; destination tree is independently read back.
function traverse(source,entries,uid,permit,destination,checkMode){
  const remaining=new Set(entries.keys());
  let count=0,bytes=0,dirs=0;
  function visit(src,dst,prefix){
    required(++dirs<=MAX_FILES*2);
    for(const name of readdirSync(fdPath(src)).sort()){
      current(permit);required(safeSegment(name));
      const rel=prefix+name,stat=lstatSync(fdPath(src)+'/'+name);
      if(stat.isDirectory()){
        required([...remaining].some(x=>x.startsWith(rel+'/')));
        let a,b;
        try{
          a=directory(fdPath(src)+'/'+name,uid,checkMode?0o755:undefined);
          if(dst!==undefined){mkdirSync(fdPath(dst)+'/'+name,{mode:0o755});b=directory(fdPath(dst)+'/'+name,uid);fchmodSync(b,0o755);required(mode(fstatSync(b))===0o755);}
          visit(a,b,rel+'/');
          if(b!==undefined)fsyncSync(b);
        }finally{if(b!==undefined)closeSync(b);if(a!==undefined)closeSync(a);}
      }else{
        required(remaining.has(rel)&&++count<=MAX_FILES);
        const data=readExact(src,name,uid,MAX_BYTES-bytes,checkMode?0o644:undefined);
        required(hash(data)===entries.get(rel));bytes+=data.length;remaining.delete(rel);
        if(dst!==undefined)writeExact(dst,name,data,uid,0o644);
      }
    }
  }
  visit(source,destination,'');required(remaining.size===0&&count===entries.size&&bytes<=MAX_BYTES);
  return {files:count,bytes};
}
function envEvidence(owner,uid,permit){
  const evidence=JSON.parse(readExact(owner,'environment.receipt.json',uid,16384,0o600).toString('utf8'));
  required(evidence.phase==='private-environment-materialized-only'
    &&Object.keys(evidence).sort().join(',')===['phase','run_id','tenant_id','namespace','plan_sha256','approval_sha256','layout_sha256','inventory_sha256','gateway_config_sha256','port','generation','expires_at','file_sha256'].sort().join(',')
    &&Object.keys(evidence.file_sha256??{}).sort().join(',')==='mysql.env,runtime.env');
  for(const k of ['run_id','tenant_id','namespace','plan_sha256','approval_sha256','layout_sha256','inventory_sha256','gateway_config_sha256','port','generation','expires_at'])required(evidence[k]===permit[k]);
  function parseEnv(contents,names){
    const text=contents.toString('utf8');
    required(text.endsWith('\n')&&Buffer.from(text,'utf8').equals(contents));
    const entries=text.slice(0,-1).split('\n').map(line=>{const i=line.indexOf('=');return [line.slice(0,i),line.slice(i+1)];});
    required(entries.length===names.length&&entries.every(([key,value],i)=>key===names[i]&&/^[A-Za-z0-9_:+/=.-]+$/.test(value)));
    return Object.fromEntries(entries);
  }
  const mysqlBytes=readExact(owner,'mysql.env',uid,16384,0o600);
  const runtimeBytes=readExact(owner,'runtime.env',uid,16384,0o600);
  try{
    required(hash(mysqlBytes)===evidence.file_sha256['mysql.env']&&hash(runtimeBytes)===evidence.file_sha256['runtime.env']);
    const mysql=parseEnv(mysqlBytes,['MYSQL_DATABASE','MYSQL_USER','MYSQL_PASSWORD','MYSQL_ROOT_PASSWORD']);
    const runtime=parseEnv(runtimeBytes,['APP_KEY','DB_PASSWORD']);
    required(mysql.MYSQL_DATABASE===permit.namespace&&mysql.MYSQL_USER===permit.namespace
      &&/^[a-f0-9]{64}$/.test(mysql.MYSQL_PASSWORD)&&/^[a-f0-9]{64}$/.test(mysql.MYSQL_ROOT_PASSWORD)
      &&mysql.MYSQL_PASSWORD!==mysql.MYSQL_ROOT_PASSWORD&&runtime.DB_PASSWORD===mysql.MYSQL_PASSWORD
      &&/^base64:[A-Za-z0-9+/]{43}=$/.test(runtime.APP_KEY)&&Buffer.from(runtime.APP_KEY.slice(7),'base64').length===32);
  }finally{mysqlBytes.fill(0);runtimeBytes.fill(0);}

  return evidence;
}
export function materializePrivateArtifacts(plan,approval,permit,inventory){
  required(process.platform==='linux'&&typeof process.geteuid==='function'&&(process.umask()&0o700)===0);
  const uid=process.geteuid(),layout=validatePrivateStageBinding(plan,approval,permit,inventory),gateway=renderPrivateGateway(plan,permit.port);
  required(/^hp_[a-f0-9]{28}$/.test(layout.namespace)&&gateway.file_sha256===permit.gateway_config_sha256);
  for(const path of ['/','/var','/var/lib']){
    const s=lstatSync(path);required(s.isDirectory()&&s.uid===0&&(s.mode&0o022)===0);
  }
  let root,owners,owner,artifacts,panel,destination,created=false;
  try{
    root=directory(ROOT,uid,0o700);
    owners=directory(fdPath(root)+'/owners',uid,0o700);
    owner=directory(fdPath(owners)+'/'+layout.namespace,uid,0o700);
    required(readdirSync(fdPath(owner)).sort().join(',')==='environment.receipt.json,mysql.env,runtime.env');
    const env=envEvidence(owner,uid,permit);
    artifacts=directory(fdPath(root)+'/artifacts',uid,0o700);
    const entries=manifest(readExact(artifacts,'panel.sha256',uid,1048576),layout.panel_manifest_sha256);
    panel=directory(fdPath(artifacts)+'/panel',uid);
    const verified=traverse(panel,entries,uid,permit,undefined,false);
    current(permit);
    // The environment claimed the owner; these files/dirs must all be new.
    mkdirSync(fdPath(owner)+'/panel',{mode:0o755});created=true;
    destination=directory(fdPath(owner)+'/panel',uid);fchmodSync(destination,0o755);required(mode(fstatSync(destination))===0o755);
    const copied=traverse(panel,entries,uid,permit,destination,false);
    const readback=traverse(destination,entries,uid,permit,undefined,true);
    required(JSON.stringify(verified)===JSON.stringify(copied)&&JSON.stringify(copied)===JSON.stringify(readback));
    fsyncSync(destination);current(permit);
    writeExact(owner,'gateway.conf',gateway.contents,uid,0o644);
    const compose=Buffer.from(JSON.stringify(layout.graph,null,2)+'\n','utf8');
    writeExact(owner,'compose.json',compose,uid,0o600);
    const proof={phase:'private-artifacts-materialized-only',run_id:layout.run_id,tenant_id:layout.tenant_id,namespace:layout.namespace,
      plan_sha256:layout.plan_sha256,approval_sha256:permit.approval_sha256,layout_sha256:permit.layout_sha256,
      inventory_sha256:permit.inventory_sha256,gateway_config_sha256:gateway.file_sha256,compose_sha256:hash(compose),
      panel_manifest_sha256:layout.panel_manifest_sha256,panel_files:readback.files,panel_bytes:readback.bytes,
      environment_file_sha256:env.file_sha256,generation:permit.generation,expires_at:permit.expires_at,port:permit.port};
    current(permit);
    writeExact(owner,'artifacts.receipt.json',Buffer.from(JSON.stringify(proof)+'\n','utf8'),uid,0o600);
    fsyncSync(owner);fsyncSync(owners);current(permit);
    required(same(lstatSync(fdPath(owners)+'/'+layout.namespace),fstatSync(owner)));
    return proof;
  }catch{
    // Preserve the owner directory and all partial artifacts. A frozen stage
    // must be reconciled by independent recovery, never overwritten or reused.
    throw Error(created?'Private artifact write incomplete; owner namespace frozen':'Private artifact write refused');
  }finally{
    for(const fd of [destination,panel,artifacts,owner,owners,root])if(fd!==undefined)closeSync(fd);
  }
}

// Independently read back the entire owner-private stage; never writes or adopts.
// A later independently pinned central record must consume this proof to resolve
// the execution fence. This is not a database stage-completion transition.
export function verifyPrivateArtifacts(plan,approval,permit,inventory){
  return readBack(plan,permit,validatePrivateStageBinding(plan,approval,permit,inventory),permit);
}

// Historical timestamps remain part of the pinned file proof. This read cannot
// renew a writer permit. Only the separately claimed runtime can install.
export function verifyRecordedArtifacts(plan,proof,filesHash){
  const now=Math.floor(Date.now()/1000);
  required(planDigest(proof)===filesHash&&proof.operation==='verified'&&proof.stage==='materialize-private-files'
    &&Number.isSafeInteger(proof.verified_at)&&proof.verified_at<=now&&proof.verified_at<proof.expires_at);
  const layout=describeLayout(plan,proof.port);
  required(planDigest(layout)===proof.layout_sha256);
  const observed=readBack(plan,proof,layout,{expires_at:now+60});
  required(planDigest({...observed,verified_at:proof.verified_at})===filesHash);
  return layout;
}

function readBack(plan,permit,layout,deadline){
  required(process.platform==='linux'&&typeof process.geteuid==='function');
  const uid=process.geteuid(),gateway=renderPrivateGateway(plan,permit.port);
  required(/^hp_[a-f0-9]{28}$/.test(layout.namespace));
  for(const path of ['/','/var','/var/lib']){
    const s=lstatSync(path);required(s.isDirectory()&&s.uid===0&&(s.mode&0o022)===0);
  }
  let root,owners,owner,artifacts,panel;
  try{
    root=directory(ROOT,uid,0o700);owners=directory(fdPath(root)+'/owners',uid,0o700);
    owner=directory(fdPath(owners)+'/'+layout.namespace,uid,0o700);
    required(readdirSync(fdPath(owner)).sort().join(',')==='artifacts.receipt.json,compose.json,environment.receipt.json,gateway.conf,mysql.env,panel,runtime.env');
    const env=envEvidence(owner,uid,permit);
    artifacts=directory(fdPath(root)+'/artifacts',uid,0o700);
    const entries=manifest(readExact(artifacts,'panel.sha256',uid,1048576),layout.panel_manifest_sha256);
    panel=directory(fdPath(owner)+'/panel',uid,0o755);
    const checked=traverse(panel,entries,uid,deadline,undefined,true);
    required(readExact(owner,'gateway.conf',uid,65536,0o644).equals(gateway.contents));
    const compose=Buffer.from(JSON.stringify(layout.graph,null,2)+'\n','utf8');
    required(readExact(owner,'compose.json',uid,65536,0o600).equals(compose));
    const raw=readExact(owner,'artifacts.receipt.json',uid,16384,0o600);
    const expected={phase:'private-artifacts-materialized-only',run_id:layout.run_id,tenant_id:layout.tenant_id,namespace:layout.namespace,
      plan_sha256:layout.plan_sha256,approval_sha256:permit.approval_sha256,layout_sha256:permit.layout_sha256,
      inventory_sha256:permit.inventory_sha256,gateway_config_sha256:gateway.file_sha256,compose_sha256:hash(compose),
      panel_manifest_sha256:layout.panel_manifest_sha256,panel_files:checked.files,panel_bytes:checked.bytes,
      environment_file_sha256:env.file_sha256,generation:permit.generation,expires_at:permit.expires_at,port:permit.port};
    required(planDigest(JSON.parse(raw.toString('utf8')))===planDigest(expected));
    current(deadline);required(same(lstatSync(fdPath(owners)+'/'+layout.namespace),fstatSync(owner)));
    return {operation:'verified',stage:permit.stage,run_id:layout.run_id,tenant_id:layout.tenant_id,namespace:layout.namespace,
      plan_sha256:layout.plan_sha256,approval_sha256:permit.approval_sha256,layout_sha256:permit.layout_sha256,
      inventory_sha256:permit.inventory_sha256,gateway_config_sha256:gateway.file_sha256,compose_sha256:hash(compose),
      panel_manifest_sha256:layout.panel_manifest_sha256,panel_files:checked.files,panel_bytes:checked.bytes,
      environment_receipt_sha256:hash(readExact(owner,'environment.receipt.json',uid,16384,0o600)),
      artifacts_receipt_sha256:hash(raw),generation:permit.generation,expires_at:permit.expires_at,port:permit.port,
      verified_at:Math.floor(Date.now()/1000)};
  }catch{throw Error('Private artifact verification refused');}
  finally{for(const fd of [panel,artifacts,owner,owners,root])if(fd!==undefined)closeSync(fd);}
}
