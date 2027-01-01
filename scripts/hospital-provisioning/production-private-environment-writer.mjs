// Linux-only private filesystem primitive. No CLI, Docker, shell or external I/O.
// It is not a host authorization adapter: the trusted caller still must obtain a
// real one-use receipt in-process from the pinned PHP command. Never execute on
// the actual VPS until the host adapter and recovery protocol are qualified.
import {constants as C,closeSync,fchmodSync,fstatSync,fsyncSync,lstatSync,mkdirSync,openSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {preparePrivateEnvironment} from './production-private-environment.mjs';
const ROOT='/var/lib/checkupino';
const required=v=>{if(!v)throw Error('Private environment write refused');};
const digest=b=>createHash('sha256').update(b).digest('hex');
const fdPath=fd=>'/proc/self/fd/'+fd;
const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino;
const privateDir=(s,uid)=>s.isDirectory()&&s.uid===uid&&(s.mode&0o777)===0o700;
const nativeDirFlags=C.O_RDONLY|C.O_DIRECTORY|C.O_NOFOLLOW;
const current=receipt=>Math.floor(Date.now()/1000)<receipt.expires_at;
function pinnedDirectory(path,uid){
  const a=lstatSync(path);
  required(privateDir(a,uid));
  const fd=openSync(path,nativeDirFlags);
  try{
    const b=fstatSync(fd);
    required(privateDir(b,uid)&&same(a,b));
    return fd;
  }catch(error){closeSync(fd);throw error;}
}
function assertPinned(parent,name,child,uid){
  const named=lstatSync(fdPath(parent)+'/'+name),opened=fstatSync(child);
  required(privateDir(named,uid)&&privateDir(opened,uid)&&same(named,opened));
}
function exclusiveWrite(dir,name,contents,uid){
  required(['mysql.env','runtime.env','environment.receipt.json'].includes(name)&&Buffer.isBuffer(contents)&&contents.length<=16384);
  const path=fdPath(dir)+'/'+name;
  const fd=openSync(path,C.O_WRONLY|C.O_CREAT|C.O_EXCL|C.O_NOFOLLOW,0o600);
  let written;
  try{
    fchmodSync(fd,0o600);
    writeFileSync(fd,contents);
    fsyncSync(fd);
    const s=fstatSync(fd); written=s;
    required(s.isFile()&&s.uid===uid&&(s.mode&0o777)===0o600&&s.nlink===1&&s.size===contents.length);
  }finally{closeSync(fd);}
  const readFd=openSync(path,C.O_RDONLY|C.O_NOFOLLOW);
  try{
    const s=fstatSync(readFd);
    required(s.isFile()&&s.uid===uid&&(s.mode&0o777)===0o600&&s.nlink===1&&same(s,written)&&digest(readFileSync(readFd))===digest(contents));
  }finally{closeSync(readFd);}
}
/**
 * Create exactly one NEW owner directory atomically. Duplicate/foreign/partial
 * directories are refused; no cleanup, adoption, overwrite or retry is attempted.
 * A phase-specific hash receipt is written last. It is not full stage completion.
 */
export function materializePrivateEnvironment(plan,approval,permit,inventory){
  required(process.platform==='linux'&&typeof process.geteuid==='function'&&(process.umask()&0o700)===0);
  const uid=process.geteuid();
  // Ancestors must not be writable by unprivileged users or redirected.
  for(const path of ['/','/var','/var/lib']){
    const s=lstatSync(path);
    required(s.isDirectory()&&s.uid===0&&(s.mode&0o022)===0);
  }
  const {files,receipt}=preparePrivateEnvironment(plan,approval,permit,inventory);
  required(/^hp_[a-f0-9]{28}$/.test(receipt.namespace));
  let root,owners,owner,created=false;
  try{
    root=pinnedDirectory(ROOT,uid);
    owners=pinnedDirectory(fdPath(root)+'/owners',uid);
    assertPinned(root,'owners',owners,uid);
    required(current(receipt));
    // mkdir (not rename or recursive mkdir) is the exclusive namespace claim.
    mkdirSync(fdPath(owners)+'/'+receipt.namespace,{mode:0o700});
    created=true;
    fsyncSync(owners);
    owner=pinnedDirectory(fdPath(owners)+'/'+receipt.namespace,uid);
    for(const [name,file] of files){
      required(current(receipt)&&file.mode===0o600);
      assertPinned(root,'owners',owners,uid);
      assertPinned(owners,receipt.namespace,owner,uid);
      exclusiveWrite(owner,name,file.contents,uid);
    }
    required(current(receipt));
    assertPinned(root,'owners',owners,uid);
    assertPinned(owners,receipt.namespace,owner,uid);
    const proof={...receipt,phase:'private-environment-materialized-only'};
    exclusiveWrite(owner,'environment.receipt.json',Buffer.from(JSON.stringify(proof)+'\n','utf8'),uid);
    fsyncSync(owner);fsyncSync(owners);
    assertPinned(owners,receipt.namespace,owner,uid);
    required(current(receipt));
    return proof; // only digests and ownership metadata, never plaintext.
  }catch{
    // Preserve any newly claimed directory; later independent recovery must
    // reconcile exact evidence. Do not remove anything, including partial files.
    throw Error(created?'Private environment write incomplete; owner namespace frozen':'Private environment write refused');
  }finally{
    for(const fd of [owner,owners,root])if(fd!==undefined)closeSync(fd);
    for(const file of files.values())file.contents.fill(0);
  }
}
