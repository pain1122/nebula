// Linux host only. One fenced private operation. No teardown, publication or grants.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {constants, openSync, closeSync} from 'node:fs';
import {request} from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {planDigest} from './production-resource-layout.mjs';
import {verifyRecordedArtifacts} from './production-private-artifacts-writer.mjs';
import {inspectReservedOwner} from './production-inventory.mjs';

const requireMatch=value=>{if(!value) throw Error('Private runtime refused');};
const sha=data=>createHash('sha256').update(data).digest('hex');
const now=()=>Math.floor(Date.now()/1000);
const equal=(a,b)=>planDigest(a)===planDigest(b);
const hex=/^[a-f0-9]{64}$/;
const fixedEnv={PATH:'/usr/bin:/bin',HOME:'/nonexistent',LC_ALL:'C'};
export const docker=(args,input,timeout=10000)=>execFileSync('/usr/bin/docker',['--host','unix:///var/run/docker.sock',...args],{
  timeout,maxBuffer:1048576,encoding:'utf8',env:fixedEnv,stdio:['pipe','pipe','pipe'],
  input:input===undefined?'':(typeof input==='string'?input:JSON.stringify(input))+'\n',
}).trim();
const compose=(layout,...args)=>docker(['compose','--env-file','/dev/null','--project-directory',layout.owner_root,
  '--project-name',layout.namespace,'--file',layout.owner_root+'/compose.json','--profile','private-routing',...args],undefined,60000);
const idFor=(layout,state,name)=>state.resources['container:'+layout.graph.services[name].container_name];

export function checkInventory(plan,layout,state,previous){
  requireMatch(state.purpose==='private-runtime-inventory-v1' && state.namespace===layout.namespace
    && state.plan_sha256===layout.plan_sha256 && state.run_id===plan.run_id && state.tenant_id===plan.tenant_id
    && equal(state.authority,plan.authority));
  if(previous){
    requireMatch(state.app===previous.app && state.db===previous.db);
    for(const [key,value] of Object.entries(previous.resources)) requireMatch(state.resources[key]===value);
  }
  const has=k=>!!idFor(layout,state,k);
  const volume=k=>!!state.resources['volume:'+layout.graph.volumes[k].name];
  const network=k=>!!state.resources['network:'+layout.graph.networks[k].name];
  for(const key of ['database','redis']) if(has(key)) requireMatch(volume(key)&&network('private'));
  if(has('app')) requireMatch(has('database')&&has('redis')&&volume('storage'));
  if(has('gateway')) requireMatch(has('app')&&network('edge'));
}

export function checkContainer(layout,key,info){
  const {graph}=layout, svc=graph.services[key];
  requireMatch(info.image===svc.image && info.hostname===key && info.privileged===false
    && info.service===key && !info.autoRemove && !info.publishAll && !info.volumesFrom?.length
    && !info.capAdd?.length && !info.devices?.length && !info.extraHosts?.length);
  requireMatch(equal(Object.keys(info.networks).sort(),svc.networks.map(k=>graph.networks[k].name).sort()));
  const bindings=key==='gateway'?{'80/tcp':[{HostIp:'127.0.0.1',HostPort:svc.ports[0].published}]}:{};
  requireMatch(equal(info.bindings??{},bindings));
  const expected=svc.volumes.map(m=>{
    if(typeof m==='object')return ['bind',m.source,m.target,false];
    const [name,target,mode]=m.split(':');
    return ['volume',graph.volumes[name].name,target,mode!=='ro'];
  });
  const mounts=info.mounts.map(m=>[m.Type,m.Type==='bind'?m.Source:m.Name,m.Destination,m.RW]);
  requireMatch(equal(mounts.sort(),expected.sort()));
}

export function attest(layout,state,shared=null){
  const {graph}=layout, running=new Set();
  const ids=Object.keys(graph.services).map(k=>idFor(layout,state,k)).filter(Boolean);
  for(const [key,network] of Object.entries(graph.networks)){
    const id=state.resources['network:'+network.name];
    if(!id)continue;
    const [internal,driver,attached]=docker(['network','inspect','--format','{{.Internal}}|{{.Driver}}|{{json .Containers}}',id]).split('|');
    const catalog=key==='catalog' && shared;
    requireMatch(internal===String(key==='private'||!!catalog) && driver==='bridge');
    for(const node of Object.keys(JSON.parse(attached)??{})){
      requireMatch(catalog ? [state.db,idFor(layout,state,'app')].includes(node) : ids.includes(node));
    }
  }
  for(const volume of Object.values(graph.volumes)){
    if(!state.resources['volume:'+volume.name])continue;
    requireMatch(docker(['volume','inspect','--format','{{.Driver}}|{{if .Options}}{{len .Options}}{{else}}0{{end}}',volume.name])==='local|0');
    const users=docker(['container','ls','--quiet','--all','--no-trunc','--filter','volume='+volume.name]);
    if(users) for(const id of users.split('\n'))requireMatch(ids.includes(id));
  }
  const fields={image:'.Image',hostname:'.Config.Hostname',running:'.State.Running',privileged:'.HostConfig.Privileged',
    service:'index .Config.Labels "com.docker.compose.service"',autoRemove:'.HostConfig.AutoRemove',
    publishAll:'.HostConfig.PublishAllPorts',networks:'.NetworkSettings.Networks',bindings:'.HostConfig.PortBindings',
    mounts:'.Mounts',volumesFrom:'.HostConfig.VolumesFrom',capAdd:'.HostConfig.CapAdd',devices:'.HostConfig.Devices',extraHosts:'.HostConfig.ExtraHosts'};
  const template=Object.values(fields).map(x=>'{{json ('+x+')}}').join('\n');
  for(const key of Object.keys(graph.services)){
    const id=idFor(layout,state,key);
    if(!id)continue;
    const rows=docker(['container','inspect','--format',template,id]).split('\n');
    requireMatch(rows.length===Object.keys(fields).length);
    const info=Object.fromEntries(Object.keys(fields).map((f,i)=>[f,JSON.parse(rows[i])]));
    if(shared && key==='app' && Object.hasOwn(info.networks,shared.name)){
      requireMatch(info.networks[shared.name].IPAddress===shared.readerIP
        && info.networks[shared.name].NetworkID===state.resources['network:'+shared.name]
        && equal(info.extraHosts,[shared.host+':'+shared.gateway]));
      delete info.networks[shared.name];
      info.extraHosts=[];
      running.add('catalog');
    }
    checkContainer(layout,key,info);
    if(info.running)running.add(key);
  }
  return running;
}

export async function waitFor(probe){
  for(let i=0;i<60;i++){
    try{return await probe();}catch(error){if(i===59)throw error;}
    await delay(1000);
  }
}

export function core(layout,state,plan){
  const sql='MYSQL_PWD="$MYSQL_PASSWORD" mysql --protocol=TCP -h 127.0.0.1 -u "$MYSQL_USER" "$MYSQL_DATABASE" -Nse "SELECT DATABASE(),@@hostname,@@server_uuid,CURRENT_USER()"';
  const result=docker(['exec',idFor(layout,state,'database'),'sh','-ec',sql]).split('\t');
  const uuid=result[2];
  requireMatch(result.length===4 && result[0]===layout.namespace && result[1]==='database'
    && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(uuid)
    && uuid!==plan.authority.server_uuid && result[3]===layout.namespace+'@%');
  requireMatch(docker(['exec',idFor(layout,state,'redis'),'redis-cli','PING'])==='PONG');
  return uuid;
}

function get(port,host,path,status){
  return new Promise((resolve,reject)=>{
    const req=request({hostname:'127.0.0.1',port,path,agent:false,headers:{Host:host,Accept:'application/json'},
      signal:AbortSignal.timeout(5000)},res=>{
      const chunks=[];let size=0;
      res.on('error',reject);
      res.on('data',c=>{if((size+=c.length)>4194304)req.destroy(Error('Oversize'));else chunks.push(c);});
      res.on('end',()=>res.complete && res.statusCode===status ? resolve(Buffer.concat(chunks)) : reject(Error('Gateway refused')));
    });
    req.on('error',reject);req.end();
  });
}

export async function verifyGateway(port,host,appearance,read=get){
  const local=(path,status=200)=>read(port,host,path,status);
  await read(port,'invalid.invalid','/panel/login',404);
  await local('/up');
  await local('/api/auth/me',401);
  const response=JSON.parse(await local('/api/site-appearance'));
  const html=(await local('/panel/login')).toString();
  const tags=[...html.matchAll(/<script id="checkupino-site-bootstrap" type="application\/json">([^<]+)<\/script>/g)];
  const expected={...appearance,hospital_site:true};
  delete expected.notice;
  for(const field of ['logo_url','logo_dark_url','icon_url']){
    if(!expected[field])continue;
    requireMatch(/^sha256:[a-f0-9]{64}$/.test(expected[field]));
    const digest=expected[field].slice(7);
    expected[field]='/api/site-appearance/logo/'+digest;
    requireMatch(sha(await local(expected[field]))===digest);
  }
  requireMatch(tags.length===1 && equal(JSON.parse(tags[0][1]),response) && equal(response,{data:expected}));
  return {appearance_sha256:planDigest(response),login_sha256:sha(html),foreign:404,anonymous:401};
}

export function validateDispatch(input,layout,state){
  const {action,approval:a,token,files,plan,profile,password}=input;
  requireMatch(['install','recover','verify','record'].includes(action) && a.stage==='install-private-runtime'
    && a.plan_sha256===layout.plan_sha256 && a.run_id===layout.run_id && a.files_sha256===planDigest(files)
    && typeof token==='string' && hex.test(token) && a.token_sha256===sha(token) && Number.isSafeInteger(a.generation)
    && Number.isSafeInteger(a.issued_at) && a.issued_at<=now() && a.issued_at+600>now());
  requireMatch(typeof password==='string' && hex.test(password) && password!==token && planDigest(profile.appearance)===plan.appearance_sha256
    && planDigest(profile.hospital_details)===plan.hospital_details_sha256 && profile.hospital_details.is_active===false);
  for(const field of ['logo_url','logo_dark_url','icon_url']){
    const value=profile.appearance[field];
    requireMatch(value==='' || value==='sha256:'+sha(Buffer.from(profile.logos[field],'base64')));
  }
  if(action==='install'||action==='recover'){
    requireMatch(a.inventory_sha256===planDigest(state) && a.generation===state.generation
      && a.recover===(action==='recover') && (a.recover || !Object.keys(state.resources).length));
  }else requireMatch(state.generation===a.generation+1);
}

// The caller keeps the random first operator password in a private vault. It
// never enters Compose, the central lease, process arguments or the receipt.
export async function execute(input,layout,{inspectReservedOwner,verifyRecordedArtifacts,attest,core,compose,docker,verifyGateway,independentPins}){
  const {action,plan,approval,token,files,profile,password,pins}=input;
  const observe=()=>inspectReservedOwner(pins,layout);
  let state=observe();
  checkInventory(plan,layout,state);
  let running=attest(layout,state);
  if(action==='inventory')return {inventory:state,inventory_sha256:planDigest(state),files_sha256:planDigest(files)};
  validateDispatch(input,layout,state);
  requireMatch(independentPins && independentPins.approval===planDigest(approval));
  if(action==='record') requireMatch(independentPins.receipt===planDigest(input.proof));
  const deadline=approval.issued_at+600, generation=approval.generation+1;
  const timeLeft=seconds=>requireMatch(now()+seconds<deadline);
  function fence(operation,proof){
    timeLeft(10);
    const result=JSON.parse(docker(['exec','-i','-u','www-data','-w','/var/www',
      '-e','CHECKUPINO_PRODUCTION_EXECUTION_LEASE=true','-e','CHECKUPINO_PRODUCTION_PRIVATE_RUNTIME=true',
      '-e','CHECKUPINO_RUNTIME_APPROVAL_SHA256='+independentPins.approval,
      ...(proof?['-e','CHECKUPINO_RUNTIME_RECEIPT_SHA256='+independentPins.receipt]:[]),
      pins.app,'php','artisan','hospital:production-execution-lease',
      'runtime-'+operation],{approval,token,...(proof?{proof}:{})}));
    requireMatch(result.operation==='runtime-'+operation && result.stage===approval.stage
      && result.run_id===plan.run_id && result.plan_sha256===layout.plan_sha256
      && result.approval_sha256===planDigest(approval) && result.files_sha256===approval.files_sha256
      && result.generation===generation && result.expires_at===deadline);
    if(proof)requireMatch(result.proof_sha256===planDigest(proof));
    return result;
  }
  function refresh(allowGrowth=false){
    verifyRecordedArtifacts(plan,files,approval.files_sha256);
    const next=observe();
    checkInventory(plan,layout,next,state);
    requireMatch(next.generation===generation && (allowGrowth || equal(next.resources,state.resources)));
    state=next;
    running=attest(layout,state);
    fence('check');
  }
  const writing=action==='install'||action==='recover';
  if(writing)fence('claim');
  refresh();
  function ensure(...keys){
    if(keys.every(k=>running.has(k)))return;
    requireMatch(writing);
    refresh();
    timeLeft(75);
    compose(layout,'up','-d','--no-build','--no-deps','--no-recreate','--pull','never',...keys);
    refresh(true);
    requireMatch(keys.every(k=>running.has(k)));
  }
  ensure('database','redis');
  const uuid=await waitFor(()=>core(layout,state,plan));
  ensure('app');
  const app=idFor(layout,state,'app');
  await waitFor(()=>docker(['exec','-u','www-data',app,'php','-r','exit(@fsockopen("127.0.0.1",9000,$errno,$error,1)?0:1);']));
  const owner=op=>{
    refresh();
    timeLeft(op==='install'?135:45);
    requireMatch(core(layout,state,plan)===uuid && running.has('app'));
    const result=JSON.parse(docker(['exec','-i','-u','www-data','-e','CHECKUPINO_OWNER_INIT_PLAN_SHA256='+layout.plan_sha256,
      app,'php','artisan','hospital:initialize-production',op],{plan,profile,password,server_uuid:uuid,expires_at:deadline},op==='install'?120000:30000));
    requireMatch(result.server_uuid===uuid && result.plan_sha256===layout.plan_sha256 && result.schema_count===40
      && result.operators===1 && result.patients===0 && result.active===false && result.shared===false
      && hex.test(result.schema_sha256) && hex.test(result.settings_sha256)
      && [result.operator_id,result.questionnaire_id].every(x=>/^[0-7][0-9a-hjkmnp-tv-z]{25}$/i.test(x)));
    return result;
  };
  // An existing gateway implies initialization already finished. Never re-seed behind it.
  const initial=owner(writing && !idFor(layout,state,'gateway')?'install':'verify');
  ensure('gateway');
  const gateway=await waitFor(()=>verifyGateway(files.port,plan.domain,profile.appearance));
  const readback=owner('verify');
  requireMatch(equal(readback,initial) && running.size===4);
  fence('check');
  const proof={operation:'private_runtime_verified',run_id:plan.run_id,tenant_id:plan.tenant_id,
    plan_sha256:layout.plan_sha256,files_sha256:approval.files_sha256,approval_sha256:planDigest(approval),
    generation,port:files.port,verified_at:now(),panel_manifest_sha256:layout.panel_manifest_sha256,
    appearance_sha256:plan.appearance_sha256,schema_count:40,operators:1,patients:0,shared:false,active:false,
    resource_sha256:planDigest(state),owner_sha256:planDigest(readback),gateway_sha256:planDigest(gateway)};
  if(action==='record'){
    requireMatch(Number.isSafeInteger(input.proof.verified_at) && input.proof.verified_at<=now()
      && equal({...proof,verified_at:input.proof.verified_at},input.proof));
    return fence('record',input.proof);
  }
  return {proof,proof_sha256:planDigest(proof)};
}

async function main(){
  requireMatch(process.platform==='linux' && process.geteuid()===0 && process.argv.length===2);
  const chunks=[];let size=0;
  for await(const chunk of process.stdin){requireMatch((size+=chunk.length)<=8388608);chunks.push(chunk);}
  const input=JSON.parse(Buffer.concat(chunks));
  const {plan,files,files_sha256}=input;
  requireMatch(['inventory','install','recover','verify','record'].includes(input.action));
  const layout=verifyRecordedArtifacts(plan,files,files_sha256);
  const fd=openSync(layout.owner_root,constants.O_DIRECTORY|constants.O_RDONLY|constants.O_NOFOLLOW);
  try{
    // Linux flock is held on the shared open file description until closeSync.
    execFileSync('/usr/bin/flock',['--nonblock','3'],{stdio:['ignore','ignore','pipe',fd],timeout:2000,env:fixedEnv});
    const result=await execute(input,layout,{inspectReservedOwner,verifyRecordedArtifacts,attest,core,compose,docker,verifyGateway,independentPins:{approval:process.env.CHECKUPINO_HOST_RUNTIME_APPROVAL_SHA256,receipt:process.env.CHECKUPINO_HOST_RUNTIME_RECEIPT_SHA256}});
    console.log(JSON.stringify(result));
  }finally{closeSync(fd);}
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  main().catch(()=>{console.error('Private runtime stopped. Preserve resources and inspect before recovery.');process.exitCode=1;});
}
