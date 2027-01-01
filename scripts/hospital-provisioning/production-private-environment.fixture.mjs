import {createHash} from 'node:crypto';
import {describeLayout,planDigest} from './production-resource-layout.mjs';
import {renderPrivateGateway} from './production-private-gateway.mjs';
const hash=v=>createHash('sha256').update(v).digest('hex');
export const id=n=>'01m'+String(n).padStart(23,'0');
export function fixture(n=1,panelManifest=hash('panel'),images={}){
  const run=id(n),tenant=id(n+1),suffix=hash('production:v3:'+run+':'+tenant).slice(0,28),ns='hp_'+suffix;
  const a={deployment_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',engine_id_sha256:hash('engine'),app_hostname:'central-app',app_name:'Proof',
    central_host:'central.example.test',database:'central_db',mysql_hostname:'central-db',server_uuid:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    projection_schema:'central_catalog',target_host:'hospital'+n+'.central.example.test',app_image_sha256:hash('app'),gateway_image_sha256:hash('gateway'),
    panel_manifest_sha256:panelManifest,mysql_image_sha256:images.mysql??hash('mysql'),redis_image_sha256:images.redis??hash('redis'),operator_email_sha256:hash('operator'),
    ledger_sha256:hash('ledger'),descriptor_sha256:hash('descriptor'),site:'marketplace'};
  const plan={installation:'production',version:3,authority:a,actor:id(n+4),operator:{first_name:'Proof',last_name:'Only',email:'proof@example.test'},
    domain:a.target_host,idempotency_key:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',appearance_sha256:hash('appearance'),hospital_details_sha256:hash('details'),
    run_id:run,tenant_id:tenant,hospital_id:id(n+2),request_sha256:hash('request'),namespace:ns,database:ns,database_user:ns,storage:ns+'_storage',
    cache:ns+'_redis',app_key_slot:ns+'_app',catalog_reader:'cr_'+suffix,media_grant_slot:ns+'_media'};
  const now=Math.floor(Date.now()/1000),layout=describeLayout(plan,28101),binding={run_id:run,plan_sha256:layout.plan_sha256,tenant_id:tenant,namespace:ns};
  const inventory={purpose:'production-preflight-v1',issued_at:now-3,worker_id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    token_sha256:hash('inventory-token'),...binding,authority:a,generation:3,
    vacant:Object.fromEntries('project containers networks volumes database database_user storage cache app_key_slot catalog_reader media_grant_slot'.split(' ').map(k=>[k,true]))};
  const approval={purpose:'production-execution-lease-v1',stage:'materialize-private-files',issued_at:now,
    worker_id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',token_sha256:hash('execution-token'),generation:3,...binding,authority:a,
    preflight_approval_sha256:hash('inspection-approved'),layout_sha256:planDigest(layout),inventory_sha256:planDigest(inventory),
    gateway_config_sha256:renderPrivateGateway(plan,28101).file_sha256,port:28101};
  const permit={operation:'authorized',stage:approval.stage,...binding,approval_sha256:planDigest(approval),layout_sha256:approval.layout_sha256,
    inventory_sha256:approval.inventory_sha256,gateway_config_sha256:approval.gateway_config_sha256,port:28101,generation:5,expires_at:now+120};
  return {plan,approval,permit,inventory};
}
