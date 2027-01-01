import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fixture} from './production-private-environment.fixture.mjs';
import {describeLayout,planDigest} from './production-resource-layout.mjs';
import {validate,connection,overlay,checkNetwork} from './production-shared-catalog.mjs';
import {exactReader,reader,projection,views} from './production-shared-sql.mjs';

const sha=s=>createHash('sha256').update(s).digest('hex');
const {plan}=fixture(), layout=describeLayout(plan,28101);
const app=sha('controller'),db=sha('central db'),token=sha('claim'),media=sha('media'),password=sha('reader');
const binding={app,db,subnet:'10.122.43.0/29',media_sha256:sha(media),reader_sha256:sha(password),projection_sha256:null};
const link=connection(plan,layout,binding);
const state={app,db,purpose:'private-runtime-inventory-v1',namespace:plan.namespace,run_id:plan.run_id,
  tenant_id:plan.tenant_id,authority:plan.authority,plan_sha256:layout.plan_sha256,generation:7,resources:{}};
const files={port:28101};
const runtime={operation:'private_runtime_verified',generation:7,plan_sha256:layout.plan_sha256,files_sha256:planDigest(files),
  resource_sha256:planDigest(state),active:false,shared:false};
const approval={stage:'revoke-shared-catalog',issued_at:Math.floor(Date.now()/1000),run_id:plan.run_id,generation:8,
  plan_sha256:layout.plan_sha256,media_sha256:sha(media),token_sha256:sha(token),binding_sha256:planDigest(binding),runtime_sha256:planDigest(runtime)};
const args={action:'revoke',plan,runtime,files,private_inventory:state,approval,token,binding,pins:{app,db}};
test('private approval binds the exact preceding inventory, runtime, token and endpoints',()=>{
  const pin=planDigest(approval);
  assert.deepEqual(validate(args,layout,pin),link);
  for(const change of [{action:'install'},{runtime:{...runtime,active:true}},{token:password},
    {private_inventory:{...state,resources:{unrelated:'other'}}},{binding:{...binding,subnet:'10.122.44.0/29'}},{pins:{db,app:db}}])
    assert.throws(()=>validate({...args,...change},layout,pin));
  assert.throws(()=>validate(args,layout,sha('wrong')));
});
test('only owner app receives private credentials, network and pinned TLS name',()=>{
  const result=overlay(plan,link,password,media);
  assert.deepEqual(Object.keys(result.services),['app']);
  const svc=result.services.app;
  assert.equal(svc.environment.ARTICLE_SHARED_MEDIA_OWNER_URL,'https://'+plan.authority.central_host);
  assert.equal(svc.environment.SHARED_CATALOG_USERNAME,plan.catalog_reader);
  assert.deepEqual(svc.extra_hosts,{[plan.authority.central_host]:'10.122.43.1'});
  assert.equal(svc.networks.catalog.ipv4_address,'10.122.43.3');
  assert.equal(svc.ports,undefined);
  assert.equal(result.networks.catalog.external,true);
  for(const subnet of ['172.18.0.0/16','10.256.3.0/29','10.0.0.1/29','10.0.0.0/24'])
    assert.throws(()=>connection(plan,layout,{subnet}));
});
test('only pinned central SQL and one owner app on the internal network',()=>{
  const info={Internal:true,EnableIPv6:false,Driver:'bridge',IPAM:{Config:[{Subnet:link.subnet,Gateway:link.gateway}]},
    Containers:{[db]:{IPv4Address:link.databaseIP+'/29'},[app]:{IPv4Address:link.readerIP+'/29'}}};
  assert.equal(checkNetwork(link,info,db,app,true),true);
  for(const change of [{Internal:false},{Containers:{}},{Containers:{...info.Containers,foreign:{}}},{EnableIPv6:true},
    {Containers:{...info.Containers,[app]:{IPv4Address:'10.122.43.5/29'}}}])
    assert.throws(()=>checkNetwork(link,{...info,...change},db,app,true));
});
const tick=String.fromCharCode(96), q=x=>tick+x+tick;
const target=plan.authority.projection_schema, user=plan.catalog_reader;
const principal=q(user)+'@'+q(link.readerIP);
const grants=['GRANT USAGE ON *.* TO '+principal,...views.map(view=>'GRANT SELECT ON '+q(target)+'.'+q(view)+' TO '+principal)];
test('reader requires every named SELECT and rejects extra grants including wildcard and role',()=>{
  exactReader(grants.join('\n'),user,link.readerIP,target);
  for(const change of [grants.slice(1),[...grants,grants[1]],[...grants,'GRANT SELECT ON *.* TO '+principal],
    [...grants,'GRANT role TO '+principal],grants.map(x=>x.replace('SELECT','UPDATE'))])
    assert.throws(()=>exactReader(change.join('\n'),user,link.readerIP,target));
});
test('revocation never drops foreign or privileged accounts',()=>{
  const attr={run:plan.run_id,plan:planDigest(plan),reader:sha(password)};
  for(const fault of ['foreign','extra','ok']){
    let dropped=false;
    const sql=query=>{
      if(query.startsWith('SELECT HOST'))return dropped?'':link.readerIP+'\t'+JSON.stringify({...attr,run:fault==='foreign'?'other':attr.run});
      if(query.startsWith('SHOW GRANTS'))return grants.join('\n')+(fault==='extra'?'\nGRANT ROLE':'');
      assert.ok(query.startsWith('DROP USER '));dropped=true;
    };
    const revoke=()=>reader(sql,plan,link.readerIP,sha(password),'revoke');
    if(fault==='ok')revoke();else assert.throws(revoke);
    assert.equal(dropped,fault==='ok');
  }
});
test('published projection creates once and rejects altered or unready views',()=>{
  const statements=views.map(view=>'CREATE SQL SECURITY DEFINER VIEW '+q(target)+'.'+q(view)+' AS SELECT 1');
  let installed=false,meta,changed=false,ready=true,created=0;
  const sql=query=>{
    if(query.includes('information_schema.SCHEMATA'))return installed?'1':'0';
    if(query.startsWith('SELECT CONCAT'))return installed?'localhost:Y':'';
    if(query.startsWith('CREATE USER')){assert.ok(query.endsWith('ACCOUNT LOCK;'));installed=true;}
    if(query.startsWith('CREATE DEFINER'))created++;
    if(query.includes('information_schema.VIEWS'))return [...views].sort().map(name=>[name,'cp_catalog_definer@localhost','DEFINER',sha(name+changed)].join('\t')).join('\n');
    if(query.includes('information_schema.TABLES'))return '11';
    if(query.startsWith('SHOW GRANTS'))return 'definer';
    if(query.startsWith('ALTER USER'))meta=query.split(" ATTRIBUTE '")[1].slice(0,-2);
    if(query.startsWith('SELECT ATTRIBUTE'))return meta;
    if(query.startsWith('SELECT ready'))return ready?'1':'0';
  };
  const snapshot=projection(sql,plan,statements,null,true);
  assert.equal(created,11);
  assert.equal(projection(sql,plan,statements,snapshot,false),snapshot);
  assert.throws(()=>projection(sql,plan,statements,sha('other'),false));
  ready=false;assert.throws(()=>projection(sql,plan,statements,snapshot,false));
  ready=true;changed=true;assert.throws(()=>projection(sql,plan,statements,snapshot,false));
  assert.equal(created,11);
});
