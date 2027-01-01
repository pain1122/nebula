import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fixture} from './production-private-environment.fixture.mjs';
import {describeLayout,planDigest} from './production-resource-layout.mjs';
import {execute,checkContainer,checkInventory,validateDispatch,verifyGateway} from './production-private-runtime.mjs';

const hash=x=>createHash('sha256').update(x).digest('hex');
const {plan}=fixture();
const profile={hospital_details:{is_active:false},appearance:{name:{fa:'نمونه'},notice:{fa:'private'},
  logo_url:'sha256:'+hash('logo'),logo_dark_url:'',icon_url:''},logos:{logo_url:Buffer.from('logo').toString('base64')}};
plan.appearance_sha256=planDigest(profile.appearance);
plan.hospital_details_sha256=planDigest(profile.hospital_details);
const layout=describeLayout(plan,28101);
const state={purpose:'private-runtime-inventory-v1',plan_sha256:layout.plan_sha256,run_id:plan.run_id,
  authority:plan.authority,tenant_id:plan.tenant_id,namespace:plan.namespace,generation:6,resources:{},app:hash('app'),db:hash('db')};
const files={port:28101}, token=hash('token');
const approval={stage:'install-private-runtime',plan_sha256:layout.plan_sha256,run_id:plan.run_id,files_sha256:planDigest(files),
  token_sha256:hash(token),issued_at:Math.floor(Date.now()/1000),generation:6,recover:false,inventory_sha256:planDigest(state)};
const input={plan,approval,files,profile,token,action:'install',password:hash('test')};
test('fresh dispatch binds exact files, generation, inventory, password channel and profile',()=>{
  validateDispatch(input,layout,state);
  for(const patch of [{action:'recover'},{action:'verify'},{action:'unknown'},{files:{port:28102}},{token:'bad'},
    {password:token},{profile:{...profile,logos:{logo_url:'AAAA'}}},{profile:{...profile,hospital_details:{is_active:true}}}])
    assert.throws(()=>validateDispatch({...input,...patch},layout,state));
  for(const patch of [{stage:'write'},{generation:7},{recover:true},{issued_at:1},{inventory_sha256:hash('other')}])
    assert.throws(()=>validateDispatch({...input,approval:{...approval,...patch}},layout,state));
});
test('approved recovery keeps volume, container and network identities distinct',()=>{
  const ns=plan.namespace;
  const partial={...state,generation:7,resources:{['volume:'+ns+'_database']:'timestamp',['container:'+ns+'_database']:hash('database'),
    ['network:'+ns+'_private']:hash('private')}};
  checkInventory(plan,layout,partial,state);
  const repeat={...approval,generation:7,inventory_sha256:planDigest(partial)};
  assert.throws(()=>validateDispatch({...input,approval:repeat},layout,partial));
  validateDispatch({...input,action:'recover',approval:{...repeat,recover:true}},layout,partial);
  validateDispatch({...input,action:'verify'},layout,partial);
  for(const key of Object.keys(partial.resources)){
    const next=structuredClone(partial);next.resources[key]=hash('replaced');
    assert.throws(()=>checkInventory(plan,layout,next,partial));
  }
  for(const key of ['volume:'+ns+'_database','network:'+ns+'_private']){
    const next=structuredClone(partial);delete next.resources[key];
    assert.throws(()=>checkInventory(plan,layout,next));
  }
  assert.throws(()=>checkInventory(plan,layout,{...state,authority:{}}));
  assert.throws(()=>checkInventory(plan,layout,{...partial,resources:{...partial.resources,['container:'+ns+'_app']:hash('app')}}));
});
test('one runtime claim, ordered install, independent readback and pin, no recreation on recovery',async()=>{
  const pins={app:state.app};
  const trace=[], resources={}, services=new Set();
  let generation=state.generation;
  const host={
    inspectReservedOwner:()=>({...state,generation,resources:{...resources}}),
    attest:()=>new Set(services),verifyRecordedArtifacts:()=>layout,
    core:()=>{assert.ok(services.has('database')&&services.has('redis'));return 'uuid';},
    verifyGateway:async()=>{assert.ok(services.has('gateway'));return {verified:true};},
    compose:(l,...args)=>{
      assert.deepEqual(args.slice(0,7),['up','-d','--no-build','--no-deps','--no-recreate','--pull','never']);
      for(const key of args.slice(7)){
        trace.push(key);services.add(key);
        resources['container:'+l.graph.services[key].container_name]=hash(key);
      }
      for(const n of Object.values(l.graph.networks))resources['network:'+n.name]=hash(n.name);
      for(const v of Object.values(l.graph.volumes))resources['volume:'+v.name]='timestamp';
    },
    docker:(args,body)=>{
      assert.ok(!args.includes(input.password)&&!args.includes(token));
      if(args.includes('hospital:production-execution-lease')){
        const op=args.at(-1),a=body.approval;
        assert.equal(body.password,undefined);
        if(op==='runtime-claim'){generation++;trace.push('claim');}
        return JSON.stringify({operation:op,stage:a.stage,run_id:plan.run_id,plan_sha256:layout.plan_sha256,
          approval_sha256:planDigest(a),files_sha256:a.files_sha256,generation,expires_at:a.issued_at+600,
          proof_sha256:body.proof?planDigest(body.proof):undefined});
      }
      if(args.includes('-r'))return '';
      assert.ok(args.includes('hospital:initialize-production'));
      assert.equal(body.password,input.password);
      trace.push(args.at(-1));
      return JSON.stringify({server_uuid:'uuid',plan_sha256:layout.plan_sha256,schema_count:40,
        operators:1,patients:0,active:false,shared:false,schema_sha256:hash('schema'),settings_sha256:hash('settings'),
        operator_id:plan.actor,questionnaire_id:plan.tenant_id});
    }
  };
  host.independentPins={approval:planDigest(approval)};
  await assert.rejects(execute({...input,pins},layout,{...host,independentPins:{approval:hash('wrong-pin')}}));
  const first=await execute({...input,pins},layout,host);
  assert.deepEqual(trace,['claim','database','redis','app','install','gateway','verify']);
  assert.equal(first.proof_sha256,planDigest(first.proof));
  trace.length=0;
  host.independentPins.receipt=first.proof_sha256;
  await assert.rejects(execute({...input,pins,action:'record',proof:first.proof},layout,{...host,independentPins:{...host.independentPins,receipt:hash('wrong-proof-pin')}}));
  const recorded=await execute({...input,pins,action:'record',proof:first.proof},layout,host);
  assert.equal(recorded.proof_sha256,first.proof_sha256);
  assert.deepEqual(trace,['verify','verify']);
  trace.length=0;
  const nextToken=hash('next-token');
  const recovered={...approval,generation,recover:true,token_sha256:hash(nextToken),inventory_sha256:planDigest(host.inspectReservedOwner())};
  host.independentPins.approval=planDigest(recovered);
  await execute({...input,pins,action:'recover',token:nextToken,approval:recovered},layout,host);
  assert.deepEqual(trace,['claim','verify','verify']);
});
test('gateway is exact read-only loopback, no extra mounts, capabilities or networks',()=>{
  const {services,networks,volumes}=layout.graph;
  const gateway={service:'gateway',hostname:'gateway',image:services.gateway.image,privileged:false,
    networks:{[networks.private.name]:{},[networks.edge.name]:{}},bindings:{'80/tcp':[{HostIp:'127.0.0.1',HostPort:'28101'}]},
    mounts:[...services.gateway.volumes.slice(0,2).map(m=>({Type:'bind',Source:m.source,Destination:m.target,RW:false})),
      {Type:'volume',Name:volumes.storage.name,Destination:'/var/www/storage',RW:false}]};
  checkContainer(layout,'gateway',gateway);
  for(const change of [{image:'wrong'},{networks:{...gateway.networks,foreign:{}}},{privileged:true},{devices:[{}]},
    {mounts:gateway.mounts.map(m=>({...m,RW:true}))},{bindings:{'80/tcp':[{HostIp:'0.0.0.0',HostPort:'28101'}]}}])
    assert.throws(()=>checkContainer(layout,'gateway',{...gateway,...change}));
});
test('cold owner HTML equals public appearance, rejects default branding, private notice and incorrect logo',async()=>{
  const {notice,...data}=profile.appearance;
  data.logo_url='/api/site-appearance/logo/'+hash('logo');data.hospital_site=true;
  const reader=fault=>async(port,host,path,status)=>{
    assert.equal(port,28101);
    if(host==='invalid.invalid'){assert.equal(status,404);return;}
    assert.equal(host,plan.domain);
    if(path==='/api/auth/me'){assert.equal(status,401);return;}
    if(path==='/up')return;
    if(path===data.logo_url)return Buffer.from(fault==='logo'?'other':'logo');
    const json=JSON.stringify({data:fault==='notice'?{...data,notice}:data});
    if(path==='/api/site-appearance')return Buffer.from(json);
    assert.equal(path,'/panel/login');
    return Buffer.from('<script id="checkupino-site-bootstrap" type="application/json">'+(fault==='default'?'{}':json)+'</script>');
  };
  await verifyGateway(28101,plan.domain,profile.appearance,reader());
  for(const fault of ['default','notice','logo'])await assert.rejects(verifyGateway(28101,plan.domain,profile.appearance,reader(fault)));
});
