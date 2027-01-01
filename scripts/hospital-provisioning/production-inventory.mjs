// Linux host only. No daemon access from PHP. All input is independently reviewed.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync, lstatSync, readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const hex = /^[a-f0-9]{64}$/;
const ulid = /^[0-7][0-9a-hjkmnp-tv-z]{25}$/;
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const requireMatch = value => { if (!value) throw Error('Inventory refused'); };
const root = '/var/lib/checkupino';
const clock = () => Math.floor(Date.now()/1000);

function docker(...args) {
  return execFileSync('/usr/bin/docker',['--host','unix:///var/run/docker.sock',...args],{
    timeout:5000, maxBuffer:1024*1024, stdio:['ignore','pipe','pipe'],
    env:{PATH:'/usr/bin:/bin', HOME:'/nonexistent', LC_ALL:'C'},
  });
}

function files(namespace, panelDigest, reserved=false) {
  for (const dir of [root,root+'/owners',root+'/slots',root+'/artifacts',root+'/artifacts/panel']) {
    requireMatch(lstatSync(dir).isDirectory());
  }
  for(const dir of ['owners','slots']) {
    const names=readdirSync(root+'/'+dir);
    const matches=names.filter(n=>n.toLowerCase().includes(namespace));
    requireMatch(names.length<=4096 && (reserved && dir==='owners'
      ? matches.length===1 && matches[0]===namespace && lstatSync(root+'/owners/'+namespace).isDirectory()
      : matches.length===0));
  }
  const file=root+'/artifacts/panel.sha256';
  const info=lstatSync(file);
  requireMatch(info.isFile() && info.size>0 && info.size<=1048576);
  const manifest=readFileSync(file);
  requireMatch(digest(manifest)===panelDigest);
  const entries=new Map();
  for(const line of manifest.toString('utf8').trimEnd().split(/\r?\n/)) {
    const m=/^([a-f0-9]{64})  ([^\\\0]+)$/.exec(line);
    requireMatch(m && !entries.has(m[2]));
    entries.set(m[2],m[1]);
  }
  requireMatch(entries.has('index.html') && entries.size<=4096);
  let bytes=0, count=0;
  function visit(dir, prefix='') {
    for(const name of readdirSync(dir)) {
      const full=dir+'/'+name, rel=prefix+name, stat=lstatSync(full);
      requireMatch(++count<=8192 && rel.length<=512);
      if(stat.isDirectory()) visit(full,rel+'/');
      else {
        requireMatch(stat.isFile() && entries.has(rel) && (bytes+=stat.size)<=256*1024*1024);
        requireMatch(digest(readFileSync(full))===entries.get(rel));
        entries.delete(rel);
      }
    }
  }
  visit(root+'/artifacts/panel');
  requireMatch(!entries.size);
}

const labels=['com.docker.compose.project','io.checkupino.namespace','io.checkupino.run','io.checkupino.tenant'];
const fmt = ['{{.Name}}',...labels.map(k=>'{{with .Labels}}{{index . "'+k+'"}}{{end}}')].join('|');
function inventory(call, target, reserved) {
  for(const kind of ['container','network','volume']) {
    const args=[kind,'ls','--quiet'];
    if(kind==='container') args.push('--all');
    if(kind!=='volume') args.push('--no-trunc');
    const names=call(...args).trim();
    const ids=names ? names.split('\n') : [];
    requireMatch(ids.length<=256 && new Set(ids).size===ids.length);
    requireMatch(ids.every(id=>kind==='volume'?/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,254}$/.test(id):hex.test(id)));
    if(kind==='container') requireMatch(ids.includes(target.app) && ids.includes(target.db));
    if(!ids.length) continue;
    const template=kind==='container'?fmt.replaceAll('.Labels','.Config.Labels'):fmt;
    const rows=call(kind,'inspect','--format',template,...ids).trimEnd().split('\n');
    requireMatch(rows.length===ids.length && new Set(rows.map(r=>r.split('|')[0])).size===rows.length);
    for(const [position,row] of rows.entries()) {
      const parts=row.split('|');
      requireMatch(parts.length===5 && parts[0] && !row.includes('<no value>'));
      if(![target.ns,target.run,target.tenant,target.reader].some(m=>row.toLowerCase().includes(m))) continue;
      requireMatch(reserved && parts.slice(1).join('|')===[target.ns,target.ns,target.run,target.tenant].join('|'));
      const name=parts[0].replace(/^\//,'');
      const items=reserved.graph[{container:'services',network:'networks',volume:'volumes'}[kind]];
      requireMatch(Object.values(items).some(x=>(x.container_name??x.name)===name));
      const label=kind==='container'?'.Config.Labels':'.Labels';
      const format=template+'|{{index '+label+' "io.checkupino.plan"}}'+(kind==='volume'?'|{{.CreatedAt}}':'');
      // Recheck the complete row against the immutable ID supplied to the
      // original inspect. Volume names have no Docker ID, so also pin creation.
      const detail=call(kind,'inspect','--format',format,ids[position]).trimEnd();
      const value=kind==='volume'?detail.split('|').at(-1):ids[position];
      if(kind==='volume')requireMatch(ids[position]===name && Number.isFinite(Date.parse(value)));
      requireMatch(detail===row+'|'+target.plan+(kind==='volume'?'|'+value:''));
      reserved.resources[kind+':'+name]=value;
    }
  }
}

// The caller provides pins, never Docker arguments, filesystem paths, SQL or vacancy flags.
export function inspect(p, read=docker, disk=files) {
  return observe(p,read,disk);
}

// Separate path for a recorded owner. Never returns a vacancy assertion.
export function inspectReservedOwner(p,layout,read=docker,disk=files) {
  requireMatch(layout.plan_sha256===p.plan && layout.tenant_id===p.tenant && layout.run_id===p.run);
  const state={graph:layout.graph,resources:{}};
  const observed=observe(p,read,disk,state);
  requireMatch(observed.namespace===layout.namespace);
  return {...observed,app:p.app,db:p.db,resources:state.resources};
}

// Post-runtime observation is separate from vacancy. The shared worker
// independently checks the precise reader ownership, grants and media row.
export function inspectCatalogOwner(p,layout,read=docker,disk=files) {
  requireMatch(layout.plan_sha256===p.plan && layout.tenant_id===p.tenant && layout.run_id===p.run);
  const state={graph:layout.graph,resources:{},catalog:true};
  const observed=observe(p,read,disk,state);
  requireMatch(observed.namespace===layout.namespace);
  return {...observed,app:p.app,db:p.db,resources:state.resources};
}

function observe(p,read,disk,reserved) {
  const issued=clock();
  const call=(...args)=>{
    requireMatch(clock()-issued<60);
    return read(...args).toString('utf8');
  };
  requireMatch(Object.keys(p).length===8);
  const {app,db,run,tenant,plan,worker,token_sha256,descriptor_sha256}=p;
  requireMatch([app,db,plan,token_sha256,descriptor_sha256].every(x=>typeof x==='string' && hex.test(x))
    && app!==db && typeof run==='string' && ulid.test(run) && typeof tenant==='string' && ulid.test(tenant)
    && typeof worker==='string' && uuid.test(worker));
  const raw=read('exec',app,'cat','/run/checkupino/production-plan.json');
  requireMatch(digest(raw)===descriptor_sha256);
  const authority=JSON.parse(raw.toString('utf8'));
  const keys='deployment_id engine_id_sha256 app_hostname app_name central_host database mysql_hostname server_uuid projection_schema target_host app_image_sha256 gateway_image_sha256 panel_manifest_sha256 mysql_image_sha256 redis_image_sha256 operator_email_sha256 ledger_sha256'.split(' ');
  requireMatch(Object.keys(authority).length===keys.length && keys.every(k=>typeof authority[k]==='string'
    && authority[k].length>0 && authority[k].length<=191 && (!k.endsWith('_sha256') || hex.test(authority[k]))));
  const a=authority;
  requireMatch(/^[a-z][a-z0-9_]{0,63}$/.test(a.database) && uuid.test(a.server_uuid)
    && a.database!==a.projection_schema && a.target_host.endsWith('.'+a.central_host));
  const engine=call('info','--format','{{.ID}}|{{.OSType}}').trim().split('|');
  requireMatch(engine.length===2 && engine[1]==='linux' && engine[0] && digest(engine[0])===a.engine_id_sha256);
  for(const [id,host] of [[app,a.app_hostname],[db,a.mysql_hostname]]) {
    requireMatch(call('container','inspect','--format','{{.Id}}|{{.Config.Hostname}}|{{.State.Running}}',id).trim()===id+'|'+host+'|true');
  }
  for(const key of ['app','gateway','mysql','redis']) {
    const img='sha256:'+a[key+'_image_sha256'];
    requireMatch(call('image','inspect','--format','{{.Id}}|{{.Os}}',img).trim()===img+'|linux');
  }
  const suffix=digest('production:v3:'+run+':'+tenant).slice(0,28);
  const ns='hp_'+suffix, reader='cr_'+suffix;
  inventory(call,{app,db,run,tenant,ns,reader,plan},reserved);
  disk(ns,a.panel_manifest_sha256,!!reserved);

  const query=sql=>call('exec',db,'mysql','--defaults-file=/run/checkupino/inventory.cnf','--protocol=SOCKET',
    '--batch','--skip-column-names','--raw','--database='+a.database,'--execute',sql).trimEnd();
  // SHOW DATABASES privilege is mandatory. Filtered information_schema is insufficient.
  const sql="SELECT DATABASE(),@@hostname,@@server_uuid,"+
    "(SELECT COUNT(*) FROM information_schema.USER_PRIVILEGES WHERE PRIVILEGE_TYPE='SHOW DATABASES' AND REPLACE(GRANTEE,CHAR(39),'')=CURRENT_USER()),"+
    "(SELECT COUNT(*) FROM information_schema.SCHEMATA WHERE LOWER(SCHEMA_NAME)='"+ns+"'),"+
    "(SELECT COUNT(*) FROM mysql.user WHERE LOWER(User) IN ('"+ns+"'"+(reserved?.catalog?"":",'"+reader+"'")+"))";
  requireMatch(query(sql)===[a.database,a.mysql_hostname,a.server_uuid,1,0,0].join('\t'));
  const owner=query("SELECT r.execution_plan_sha256,JSON_LENGTH(r.events),r.domain,t.public_id FROM hospital_provisioning_runs r "+
    "JOIN tenant_instances t ON t.id=r.tenant_instance_id JOIN marketplace_hospitals h ON h.id=t.marketplace_hospital_id "+
    "WHERE r.public_id='"+run+"' AND r.mode='production_plan' AND r.status='reserved' AND t.state='disabled' "+
    "AND t.domain=r.domain AND h.is_active=0 AND h.archived_at IS NULL LIMIT 2").split('\t');
  requireMatch(owner.length===4 && owner[0]===plan && /^[1-9][0-9]{0,8}$/.test(owner[1])
    && owner[2]===a.target_host && owner[3]===tenant);
  // The grant schema is optional in P-prod.a. A permissions error never proves absence.
  try {
    const count=query("SELECT COUNT(*) FROM shared_catalog_media_grants WHERE tenant_id='"+tenant+"'");
    requireMatch(count==='0' || (reserved?.catalog && count==='1'));
  } catch (error) {
    const missing="ERROR 1146 (42S02) at line 1: Table '"+a.database+".shared_catalog_media_grants' doesn't exist";
    requireMatch(!reserved?.catalog && error.status===1 && error.stderr?.toString().trim()===missing);
  }
  requireMatch(clock()>=issued && clock()-issued<60);
  if(reserved) return {purpose:'private-runtime-inventory-v1',run_id:run,plan_sha256:plan,tenant_id:tenant,
    namespace:ns,authority:{...a,descriptor_sha256,site:'marketplace'},generation:Number(owner[1])};
  return {purpose:'production-preflight-v1',issued_at:issued,worker_id:worker,token_sha256,run_id:run,
    plan_sha256:plan,tenant_id:tenant,namespace:ns,authority:{...a,descriptor_sha256,site:'marketplace'},
    generation:Number(owner[1]),vacant:Object.fromEntries('project containers networks volumes database database_user storage cache app_key_slot catalog_reader media_grant_slot'.split(' ').map(k=>[k,true]))};
}

if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try {
    requireMatch(process.platform==='linux' && process.argv.length===2);
    const input=Buffer.alloc(4097);
    let n=0;
    for await(const chunk of process.stdin) {
      requireMatch(n+chunk.length<=4096);
      chunk.copy(input,n); n+=chunk.length;
    }
    console.log(JSON.stringify(inspect(JSON.parse(input.subarray(0,n).toString('utf8')))));
  } catch {
    console.error('Production inventory unavailable or conflicting.');
    process.exitCode=1;
  }
}
