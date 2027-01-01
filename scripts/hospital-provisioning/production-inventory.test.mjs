import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {inspect,inspectReservedOwner} from './production-inventory.mjs';

const hash=s=>createHash('sha256').update(s).digest('hex');
const id='cccccccc-1111-4111-8111-cccccccccccc';
const source={deployment_id:id,engine_id_sha256:hash('engine'),app_hostname:'central',app_name:'Proof',
  central_host:'central.test',database:'proof_app',mysql_hostname:'writer',server_uuid:id,
  projection_schema:'projection',target_host:'one.central.test'};
for(const field of ['app_image','gateway_image','panel_manifest','mysql_image','redis_image','operator_email','ledger']){
  source[field+'_sha256']=hash(field);
}
const raw=Buffer.from(JSON.stringify(source));
const pins={app:hash('app'),db:hash('db'),run:'01'+'a'.repeat(24),tenant:'01'+'b'.repeat(24),plan:hash('plan'),
  worker:id,token_sha256:hash('synthetic'),descriptor_sha256:hash(raw)};
const ns='hp_'+hash('production:v3:'+pins.run+':'+pins.tenant).slice(0,28);
function proof(fault='',input=pins,reserved=false) {
  const read=(kind,op,...args)=>{
    if(kind==='exec' && op===pins.app) return fault==='descriptor'?Buffer.from('{}'):raw;
    if(kind==='info') return (fault==='engine'?'other':'engine')+'|linux';
    if(kind==='image') return (fault==='image'?'wrong':args.at(-1))+'|linux';
    if(kind==='exec' && op===pins.db) {
      const sql=args.at(-1);
      assert.match(sql,/^SELECT /);
      assert.doesNotMatch(sql,/;|\b(?:UPDATE|DELETE|INSERT|ALTER|DROP)\b/i);
      if(sql.startsWith('SELECT DATABASE')) return [source.database,'writer',fault==='uuid'?'other':id,
        fault==='restricted'?0:1,Number(fault==='schema'),Number(fault==='user')].join('\t');
      if(sql.includes('hospital_provisioning_runs')) return [fault==='plan'?'wrong':pins.plan,'1',source.target_host,
        fault==='owner'?'other':pins.tenant].join('\t');
      assert.match(sql,/shared_catalog_media_grants/);
      if(fault==='sql') throw Error('unavailable');
      return fault==='grant'?'1':'0';
    }
    if(op==='ls') return kind==='container'?pins.app+'\n'+pins.db+(reserved?'\n'+hash('ownerApp'):''):kind==='network'?hash('network'):'other';
    assert.equal(op,'inspect');
    if(args[1].includes('.State.Running')) return args.at(-1)+'|'+(fault==='hostname'?'wrong':args.at(-1)===pins.db?'writer':'central')+'|true';
    if(reserved&&kind==='container'){
      const owned='/'+ns+'_app|'+ns+'|'+ns+'|'+pins.run+'|'+(fault==='foreign'?pins.run:pins.tenant);
      if(args[1].includes('io.checkupino.plan'))return owned+'|'+(fault==='wrongPlan'?hash('other'):pins.plan);
      return 'existing||||\nsecond||||\n'+owned;
    }
    if(fault==='incomplete') return '';
    return (fault===kind?ns:'existing')+'|'+(fault==='label'?pins.tenant:'')+'|||'+(kind==='container'?'\nsecond||||':'');
  };
  if(reserved)return inspectReservedOwner(input,{namespace:ns,plan_sha256:pins.plan,tenant_id:pins.tenant,run_id:pins.run,
    graph:{services:{app:{container_name:ns+'_app'}}}},read,()=>{});
  return inspect(input,read,(name,sha)=>{
    assert.equal(name,ns);
    assert.equal(sha,source.panel_manifest_sha256);
    if(fault==='disk') throw Error('occupied');
  });
}
test('reserved owner needs exact labels, plan and identity and cannot report vacancy',()=>{
  const state=proof('',pins,true);
  assert.deepEqual(state.resources,{['container:'+ns+'_app']:hash('ownerApp')});
  assert.equal(state.vacant,undefined);
  for(const fault of ['foreign','wrongPlan','schema','user','grant','owner'])assert.throws(()=>proof(fault,pins,true));
});
test('returns the b1 envelope without credentials or installation commands',()=>{
  const response=proof();
  assert.equal(response.generation,1);
  assert.equal(response.namespace,ns);
  assert.equal(response.authority.descriptor_sha256,pins.descriptor_sha256);
  assert.equal(Object.keys(response.vacant).length,11);
  assert.equal(response.purpose,'production-preflight-v1');
  assert.equal(response.token,undefined);
});
for(const fault of ['descriptor','engine','image','uuid','restricted','schema','user','plan','owner','sql','grant',
  'hostname','incomplete','container','network','volume','label','disk']){
  test('refuse '+fault,()=>assert.throws(()=>proof(fault)));
}
test('reject arbitrary selectors before querying',()=>assert.throws(()=>proof('',{...pins,run:"' OR 1=1"})));
