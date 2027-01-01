// Pure local assembly. No filesystem, Docker, subprocess, network, or CLI entry point.
// The caller must obtain a real, current one-use lease from the PHP worker and later
// atomically qualify native resource writes. A JSON object alone is not authorization.
import {createHash,randomBytes} from 'node:crypto';
import {describeLayout,planDigest} from './production-resource-layout.mjs';
import {renderPrivateGateway} from './production-private-gateway.mjs';
const hex=/^[a-f0-9]{64}$/;
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const required=(v)=>{if(!v)throw Error('Private stage refused');};
const digest=v=>createHash('sha256').update(v).digest('hex');
const isDigest=v=>typeof v==='string'&&hex.test(v)&&v!=='0'.repeat(64);
const keys=(v,w)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===w.length&&w.every(k=>Object.hasOwn(v,k));
const approvalFields=['purpose','stage','issued_at','worker_id','token_sha256','generation','run_id','plan_sha256','tenant_id','namespace',
  'authority','preflight_approval_sha256','layout_sha256','inventory_sha256','gateway_config_sha256','port'];
const permitFields=['operation','stage','run_id','plan_sha256','tenant_id','namespace','approval_sha256','layout_sha256',
  'inventory_sha256','gateway_config_sha256','port','generation','expires_at'];
const inventoryFields=['purpose','issued_at','worker_id','token_sha256','run_id','plan_sha256','tenant_id','namespace','authority','generation','vacant'];
const vacantFields=['project','containers','networks','volumes','database','database_user','storage','cache','app_key_slot','catalog_reader','media_grant_slot'];

function envLine(key,value){
  // Never accept arbitrary dotenv names, shell interpolation, quotes or line breaks.
  required(/^[A-Z][A-Z0-9_]*$/.test(key)&&typeof value==='string'&&/^[A-Za-z0-9_:+/=.-]+$/.test(value));
  return key+'='+value+'\n';
}
function envText(fields){return Buffer.from(Object.entries(fields).map(([key,value])=>envLine(key,value)).join(''),'utf8');}

/**
 * Validate the pinned plan, independently approved layout and freshly repeated
 * negative inventory against the exact stage-specific dispatch receipt.
 * Pure function: generates random in-memory secret files; never prints or writes.
 */
export function validatePrivateStageBinding(plan,approval,permit,inventory){
  required(keys(approval,approvalFields)&&keys(permit,permitFields)&&keys(inventory,inventoryFields));
  const now=Math.floor(Date.now()/1000);
  required(approval.purpose==='production-execution-lease-v1'&&approval.stage==='materialize-private-files'
    &&permit.operation==='authorized'&&permit.stage===approval.stage
    &&Number.isSafeInteger(approval.issued_at)&&approval.issued_at<=now
    &&Number.isSafeInteger(permit.expires_at)&&permit.expires_at===approval.issued_at+120&&now<permit.expires_at
    &&Number.isSafeInteger(approval.generation)&&approval.generation>=1
    &&permit.generation===approval.generation+2&&Number.isSafeInteger(permit.generation)
    &&typeof approval.worker_id==='string'&&uuid.test(approval.worker_id)
    &&[approval.token_sha256,approval.preflight_approval_sha256,approval.layout_sha256,approval.inventory_sha256,approval.gateway_config_sha256,permit.approval_sha256].every(isDigest)
    &&permit.approval_sha256===planDigest(approval));
  const layout=describeLayout(plan,approval.port);
  required(approval.layout_sha256===planDigest(layout)&&permit.layout_sha256===approval.layout_sha256
    &&approval.inventory_sha256===planDigest(inventory)&&permit.inventory_sha256===approval.inventory_sha256
    &&permit.port===approval.port&&approval.plan_sha256===layout.plan_sha256
    &&approval.gateway_config_sha256===renderPrivateGateway(plan,approval.port).file_sha256
    &&permit.gateway_config_sha256===approval.gateway_config_sha256);
  for(const current of [approval,permit,inventory]){
    for(const field of ['run_id','plan_sha256','tenant_id','namespace'])required(current[field]===layout[field]);
  }
  required(planDigest(approval.authority)===planDigest(plan.authority)
    &&planDigest(inventory.authority)===planDigest(plan.authority)
    &&inventory.purpose==='production-preflight-v1'
    &&typeof inventory.worker_id==='string'&&uuid.test(inventory.worker_id)&&isDigest(inventory.token_sha256)
    &&Number.isSafeInteger(inventory.issued_at)&&inventory.issued_at<=approval.issued_at
    &&inventory.issued_at>=approval.issued_at-60&&inventory.generation===approval.generation
    &&keys(inventory.vacant,vacantFields)&&vacantFields.every(k=>inventory.vacant[k]===true));
  return layout;
}

export function preparePrivateEnvironment(plan,approval,permit,inventory){
  const layout=validatePrivateStageBinding(plan,approval,permit,inventory);
  const ns=layout.namespace;
  const dbPassword=randomBytes(32).toString('hex'),rootPassword=randomBytes(32).toString('hex'),appKey='base64:'+randomBytes(32).toString('base64');
  required(dbPassword!==rootPassword);
  const mysql=envText({MYSQL_DATABASE:ns,MYSQL_USER:ns,MYSQL_PASSWORD:dbPassword,MYSQL_ROOT_PASSWORD:rootPassword});
  const runtime=envText({APP_KEY:appKey,DB_PASSWORD:dbPassword});
  const files=new Map([
    ['mysql.env',{mode:0o600,contents:mysql}],
    ['runtime.env',{mode:0o600,contents:runtime}],
  ]);
  const receipt={phase:'private-environment-prepared-only',run_id:layout.run_id,tenant_id:layout.tenant_id,namespace:ns,
    plan_sha256:layout.plan_sha256,approval_sha256:permit.approval_sha256,layout_sha256:permit.layout_sha256,
    inventory_sha256:permit.inventory_sha256,gateway_config_sha256:permit.gateway_config_sha256,
    port:permit.port,generation:permit.generation,expires_at:permit.expires_at,
    file_sha256:Object.fromEntries([...files].map(([name,file])=>[name,digest(file.contents)]))};
  return {files,receipt};
}
