// Fixed Linux worker. Only connects an already verified, disabled private owner.
import {createHash} from 'node:crypto';
import {constants,openSync,closeSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {planDigest} from './production-resource-layout.mjs';
import {verifyRecordedArtifacts} from './production-private-artifacts-writer.mjs';
import {inspectCatalogOwner} from './production-inventory.mjs';
import {attest,core,docker,verifyGateway,waitFor,checkInventory} from './production-private-runtime.mjs';
import {projection,reader} from './production-shared-sql.mjs';

const must=value=>{if(!value)throw Error('Private catalog refused');};
const hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const now=()=>Math.floor(Date.now()/1000);
const sha=s=>createHash('sha256').update(s).digest('hex');
const equal=(x,y)=>planDigest(x)===planDigest(y);
const appKey=l=>'container:'+l.graph.services.app.container_name;

export function connection(plan,layout,binding){
  const subnet=binding.subnet;
  const m=/^10\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.0\/29$/.exec(subnet);
  must(m&&Number(m[1])<256&&Number(m[2])<256 && layout.plan_sha256===planDigest(plan));
  const prefix='10.'+m[1]+'.'+m[2]+'.';
  return {host:plan.authority.central_host,subnet,name:layout.namespace+'_catalog',
    gateway:prefix+'1',databaseIP:prefix+'2',readerIP:prefix+'3'};
}

export function overlay(plan,link,password,media){
  must(hex(password)&&hex(media)&&password!==media);
  // Supplied through stdin. Never mutate the recorded compose.json or runtime.env.
  return {services:{app:{environment:{
    ARTICLE_SHARED_CATALOG_ENABLED:'true',ARTICLE_SHARED_MEDIA_OWNER_URL:'https://'+link.host,
    ARTICLE_SHARED_MEDIA_TOKEN:media,SHARED_CATALOG_HOST:'central-db',SHARED_CATALOG_PORT:'3306',
    SHARED_CATALOG_DATABASE:plan.authority.projection_schema,SHARED_CATALOG_USERNAME:plan.catalog_reader,
    SHARED_CATALOG_PASSWORD:password
  },extra_hosts:{[link.host]:link.gateway},networks:{private:{},catalog:{ipv4_address:link.readerIP}}}},
    networks:{catalog:{name:link.name,external:true}}};
}

export function validate(input,layout,approved){
  const {action,plan,approval:a,binding:b,token,runtime,files,pins,private_inventory:base}=input;
  must(['install','verify','record','revoke'].includes(action)&&hex(token)&&sha(token)===a.token_sha256
    && a.stage===(action==='revoke'?'revoke-shared-catalog':'attach-shared-catalog')
    && a.run_id===plan.run_id && a.plan_sha256===layout.plan_sha256 && a.runtime_sha256===planDigest(runtime)
    && runtime.operation==='private_runtime_verified' && runtime.plan_sha256===layout.plan_sha256
    && runtime.active===false && runtime.shared===false && runtime.files_sha256===planDigest(files)
    && a.generation===runtime.generation+1 && Number.isSafeInteger(a.issued_at)
    && a.issued_at<=now() && now()<a.issued_at+600 && approved===planDigest(a)
    && a.binding_sha256===planDigest(b) && a.media_sha256===b.media_sha256
    && hex(b.media_sha256) && hex(b.reader_sha256) && (b.projection_sha256===null||hex(b.projection_sha256))
    && b.app===pins.app && b.db===pins.db && base.app===b.app && base.db===b.db
    && runtime.resource_sha256===planDigest({...base,generation:runtime.generation}));
  checkInventory(plan,layout,base);
  if(action!=='revoke')must(hex(input.reader_password)&&hex(input.media_token)&&hex(input.password)
    && new Set([token,input.reader_password,input.media_token,input.password]).size===4
    && sha(input.reader_password)===b.reader_sha256 && sha(input.media_token)===b.media_sha256
    && planDigest(input.profile.appearance)===plan.appearance_sha256
    && planDigest(input.profile.hospital_details)===plan.hospital_details_sha256);
  return connection(plan,layout,b);
}

export function checkNetwork(link,info,db,app,attached){
  must(info.Internal===true && info.Driver==='bridge' && info.EnableIPv6===false
    && info.IPAM.Config.length===1 && info.IPAM.Config[0].Subnet===link.subnet
    && info.IPAM.Config[0].Gateway===link.gateway);
  const endpoints=info.Containers??{};
  for(const [id,n] of Object.entries(endpoints)){
    must([db,app].includes(id) && n.IPv4Address===(id===db?link.databaseIP:link.readerIP)+'/29');
  }
  if(attached)must(endpoints[db] && endpoints[app]);
  return !!endpoints[db];
}

async function run(input,layout){
  const {plan,files,pins,approval:a,token,binding:b,action,private_inventory:base}=input;
  const pin=process.env.CHECKUPINO_HOST_SHARED_APPROVAL_SHA256;
  const receipt=process.env.CHECKUPINO_HOST_SHARED_RECEIPT_SHA256;
  const link=validate(input,layout,pin);
  const extended=structuredClone(layout);
  extended.graph.networks.catalog={name:link.name};
  const networkKey='network:'+link.name;
  const app=appKey(layout),gateway='container:'+layout.graph.services.gateway.container_name;
  const time=()=>must(now()+35<a.issued_at+600);
  const inspect=()=>{
    time();
    const state=inspectCatalogOwner(pins,extended);
    checkInventory(plan,layout,state);
    const resources={...state.resources};
    delete resources[networkKey];
    resources[app]=base.resources[app];
    must(equal(resources,base.resources) && hex(state.resources[app]));
    const running=attest(extended,state,link);
    must(['database','redis','gateway','app'].every(k=>running.has(k)));
    const network=state.resources[networkKey],attached=running.has('catalog');
    let connected=false;
    if(network){
      const info=JSON.parse(docker(['network','inspect','--format','{{json .}}',network]));
      connected=checkNetwork(link,info,pins.db,state.resources[app],attached);
    }
    return {state,network,attached,connected};
  };
  const control=(op,proof)=>{
    time();
    const reply=JSON.parse(docker(['exec','-i','-u','www-data','-w','/var/www',
      '-e','CHECKUPINO_PRODUCTION_EXECUTION_LEASE=true','-e','CHECKUPINO_PRODUCTION_SHARED_CATALOG=true',
      '-e','CHECKUPINO_SHARED_APPROVAL_SHA256='+pin,...(proof?['-e','CHECKUPINO_SHARED_RECEIPT_SHA256='+receipt]:[]),
      pins.app,'php','artisan','hospital:production-execution-lease','shared-'+op],
      {approval:a,token,...(proof?{proof}:{})},30000));
    must(reply.operation==='shared-'+op && reply.approval_sha256===pin && reply.run_id===plan.run_id
      && reply.runtime_sha256===a.runtime_sha256 && reply.plan_sha256===a.plan_sha256 && reply.generation===a.generation);
    return reply;
  };
  let current=inspect();
  const check=control('check');
  const sql=query=>{
    time();
    return docker(['exec','-i',pins.db,'sh','-ec',
      'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql --protocol=SOCKET -uroot --batch --raw --skip-column-names --database="$1"',
      'sh',plan.authority.database],query,30000);
  };
  must(sql('SELECT DATABASE(),@@hostname,@@server_uuid;')===[plan.authority.database,plan.authority.mysql_hostname,plan.authority.server_uuid].join('\t'));
  const changeApp=async shared=>{
    const data=shared?overlay(plan,link,input.reader_password,input.media_token):undefined;
    control('check');
    docker(['compose','--env-file','/dev/null','--project-directory',layout.owner_root,'--project-name',layout.namespace,
      '--file',layout.owner_root+'/compose.json',...(shared?['--file','-']:[]),
      'up','-d','--no-build','--no-deps','--force-recreate','--pull','never','app'],data,90000);
    current=inspect();
    must(current.attached===shared);
    await waitFor(()=>docker(['exec','-u','www-data',current.state.resources[app],'php','-r','exit(@fsockopen("127.0.0.1",9000,$n,$e,1)?0:1);']));
    docker(['exec',current.state.resources[gateway],'nginx','-s','reload']);
  };
  const account=(op)=>reader(sql,plan,link.readerIP,b.reader_sha256,op,input.reader_password);
  if(action==='revoke'){
    control('revoke');
    if(current.attached)await changeApp(false);
    current=inspect();
    if(current.connected)docker(['network','disconnect',current.network,pins.db]);
    account('revoke');
    current=inspect();
    if(current.network){
      must(!current.connected && !current.attached);
      docker(['network','rm',current.network]);
    }
    must(!inspect().network);
    return {operation:'private_catalog_revoked',runtime_sha256:a.runtime_sha256,active:false};
  }
  const write=action==='install';
  must(!check.revoked && (!write || !check.attached));
  const uuid=core(layout,current.state,plan);
  const owner=op=>{
    control('check');
    const result=JSON.parse(docker(['exec','-i','-u','www-data','-w','/var/www','-e',
      'CHECKUPINO_OWNER_INIT_PLAN_SHA256='+layout.plan_sha256,current.state.resources[app],
      'php','artisan','hospital:initialize-production',op],{plan,profile:input.profile,password:input.password,
        server_uuid:uuid,expires_at:a.issued_at+600,media_sha256:b.media_sha256,reader_sha256:b.reader_sha256,
        gateway_ip:link.gateway,database_ip:link.databaseIP,reader_ip:link.readerIP},60000));
    must(result.server_uuid===uuid && result.plan_sha256===layout.plan_sha256 && result.schema_count===41
      && result.active===false && result.shared===(op==='verify-shared') && result.operators===1 && result.patients===0);
    return result;
  };
  if(write && !current.attached){
    must(current.state.resources[app]===base.resources[app]);
    owner('references');
  }
  control('check');
  const snapshot=projection(sql,plan,check.statements,b.projection_sha256,write);
  if(write && !current.attached){
    control('check');
    if(!current.network){
      const labels={...layout.graph.services.app.labels,'com.docker.compose.project':layout.namespace};
      docker(['network','create','--internal','--subnet',link.subnet,'--gateway',link.gateway,
        ...Object.entries(labels).flatMap(([k,v])=>['--label',k+'='+v]),link.name]);
      current=inspect();
    }
    must(current.network);
    if(!current.connected){
      docker(['network','connect','--ip',link.databaseIP,'--alias','central-db',current.network,pins.db]);
      current=inspect();
    }
    must(current.connected);
    control('check');
    account('attach');
    await changeApp(true);
  }
  must(current.attached && current.connected);
  account('verify');
  const readback=owner('verify-shared');
  must(readback.media_status===404 && readback.published>0);
  const appearance={...input.profile.appearance,shared_catalog_mode:'separate'};
  await waitFor(()=>verifyGateway(files.port,plan.domain,appearance));
  account('verify');
  must(projection(sql,plan,check.statements,snapshot,false)===snapshot);
  const final=inspect();
  must(final.attached && final.connected && equal(final.state.resources,current.state.resources)
    && core(layout,final.state,plan)===uuid);
  control('check');
  const proof={operation:'private_catalog_verified',run_id:plan.run_id,tenant_id:plan.tenant_id,
    plan_sha256:a.plan_sha256,runtime_sha256:a.runtime_sha256,approval_sha256:pin,binding_sha256:a.binding_sha256,
    verified_at:now(),statements_sha256:planDigest(check.statements),schema_count:41,views:11,reader:plan.catalog_reader,
    read_only:true,media_status:404,active:false,resource_sha256:planDigest(final.state.resources),
    projection_sha256:snapshot,owner_sha256:planDigest(readback)};
  if(action!=='record')return {proof,proof_sha256:planDigest(proof)};
  must(receipt===planDigest(input.proof) && equal({...proof,verified_at:input.proof.verified_at},input.proof));
  const result=control('record',input.proof);
  must(result.proof_sha256===receipt);
  return result;
}

async function main(){
  must(process.platform==='linux' && process.geteuid()===0 && process.argv.length===2);
  const chunks=[];let size=0;
  for await(const chunk of process.stdin){must((size+=chunk.length)<=8388608);chunks.push(chunk);}
  const input=JSON.parse(Buffer.concat(chunks));
  const layout=verifyRecordedArtifacts(input.plan,input.files,input.runtime.files_sha256);
  const fd=openSync(layout.owner_root,constants.O_DIRECTORY|constants.O_RDONLY|constants.O_NOFOLLOW);
  try{
    execFileSync('/usr/bin/flock',['--nonblock','3'],{stdio:['ignore','ignore','pipe',fd],timeout:2000});
    console.log(JSON.stringify(await run(input,layout)));
  }finally{closeSync(fd);}
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  main().catch(()=>{console.error('Private catalog refused. Preserve resources for inspection.');process.exitCode=1;});
}
