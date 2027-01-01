// Pure host-side layout for a separately authorized production plan.
// This module never executes Docker, reads secrets, installs, or activates anything.
import {createHash} from 'node:crypto';
const hex=/^[a-f0-9]{64}$/;
const ulid=/^[0-7][0-9a-hjkmnp-tv-z]{25}$/;
const requireMatch=(v)=>{if(!v)throw Error('Production layout refused');};
const digest=(v)=>createHash('sha256').update(v).digest('hex');
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
function ordered(v){
  if(Array.isArray(v))return v.map(ordered);
  if(object(v))return Object.fromEntries(Object.keys(v).sort().map(k=>[k,ordered(v[k])]));
  requireMatch(typeof v==='string'||typeof v==='boolean'||v===null||(Number.isSafeInteger(v)));
  return v;
}
// Match PHP planDigest: sorted keys, unescaped Unicode, escaped slashes/line separators.
export const planDigest=plan=>digest(JSON.stringify(ordered(plan)).replaceAll('/', '\\/').replaceAll('\u2028','\\u2028').replaceAll('\u2029','\\u2029'));
function keys(v, expected){return object(v)&&Object.keys(v).length===expected.length&&expected.every(k=>Object.hasOwn(v,k));}
const planFields=['installation','version','authority','actor','operator','domain','idempotency_key','appearance_sha256','hospital_details_sha256','run_id','tenant_id','hospital_id','request_sha256','namespace','database','database_user','storage','cache','app_key_slot','catalog_reader','media_grant_slot'];
const authorityFields=['deployment_id','engine_id_sha256','app_hostname','app_name','central_host','database','mysql_hostname','server_uuid','projection_schema','target_host','app_image_sha256','gateway_image_sha256','panel_manifest_sha256','mysql_image_sha256','redis_image_sha256','operator_email_sha256','ledger_sha256','descriptor_sha256','site'];
const label=/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
// Pure description, never inspection or execution authority. Consumers must verify
// their own distinct approved receipt and pin the deterministic resulting digest.
export function describeLayout(plan, port){
  requireMatch(keys(plan,planFields)&&keys(plan.authority,authorityFields)&&plan.installation==='production'&&plan.version===3
    &&[plan.run_id,plan.tenant_id,plan.hospital_id,plan.actor].every(v=>typeof v==='string'&&ulid.test(v))
    &&[plan.appearance_sha256,plan.hospital_details_sha256,plan.request_sha256].every(v=>typeof v==='string'&&hex.test(v)));
  const a=plan.authority;const d=planDigest(plan);

  const suffix=digest('production:v3:'+plan.run_id+':'+plan.tenant_id).slice(0,28),ns='hp_'+suffix;
  requireMatch([plan.namespace,plan.database,plan.database_user].every(x=>x===ns)
    &&plan.storage===ns+'_storage'&&plan.cache===ns+'_redis'&&plan.app_key_slot===ns+'_app'
    &&plan.catalog_reader==='cr_'+suffix&&plan.media_grant_slot===ns+'_media'
    &&ns!==a.database&&ns!==a.projection_schema);
  requireMatch(typeof a.central_host==='string'&&a.central_host.split('.').length>=2&&a.central_host.split('.').every(x=>label.test(x))
    &&typeof plan.domain==='string'&&plan.domain===a.target_host&&plan.domain===plan.domain.split('.')[0]+'.'+a.central_host
    &&label.test(plan.domain.split('.')[0])&&a.site==='marketplace'
    &&['app','gateway','mysql','redis'].every(k=>hex.test(a[k+'_image_sha256']))&&hex.test(a.panel_manifest_sha256)
    &&Number.isInteger(port)&&port>=28100&&port<=28199);
  const owner='/var/lib/checkupino/owners/'+ns;
  const labels={'io.checkupino.namespace':ns,'io.checkupino.run':plan.run_id,'io.checkupino.tenant':plan.tenant_id,'io.checkupino.plan':d};
  function service(component,image,extra){return {image:'sha256:'+image,container_name:ns+'_'+component,hostname:component,labels,...extra};}
  const runtime={APP_ENV:'production',APP_DEBUG:'false',APP_URL:'https://'+plan.domain,
    CHECKUPINO_SITE_KEY:ns,CHECKUPINO_HOSPITAL_SITE:'true',CHECKUPINO_CONTENT_OWNER:plan.tenant_id,
    CHECKUPINO_PRODUCTION_PLAN_ONLY:'false',CHECKUPINO_PRODUCTION_PREFLIGHT:'false',CHECKUPINO_PRODUCTION_EXECUTION_LEASE:'false',CHECKUPINO_PRODUCTION_PRIVATE_FILES_RECEIPT:'false',
    CHECKUPINO_HOSPITAL_PROVISIONING_SIMULATION:'false',CHECKUPINO_HOSPITAL_PROVISIONING_EXECUTE_PLANS:'false',
    CHECKUPINO_HOSPITAL_PROVISIONING_PLANNING:'false',CHECKUPINO_HOSPITAL_PROVISIONING_SHARED_CATALOG:'false',
    CHECKUPINO_HOSPITAL_PROVISIONING_LOCAL:'false',DB_CONNECTION:'mysql',DB_HOST:'database',DB_PORT:'3306',
    DB_DATABASE:ns,DB_USERNAME:ns,REDIS_HOST:'redis',REDIS_PORT:'6379',SESSION_DRIVER:'database',CACHE_STORE:'redis',
    SESSION_DOMAIN:'null',SESSION_SECURE_COOKIE:'true',SESSION_COOKIE:'hospital_'+plan.tenant_id,
    SANCTUM_STATEFUL_DOMAINS:plan.domain,CORS_ALLOWED_ORIGINS:'https://'+plan.domain,
    ARTICLE_SHARED_CATALOG_ENABLED:'false',ARTICLE_SHARED_MEDIA_OWNER_ENABLED:'false',EDITORIAL_PDF_ENABLED:'false',
    EDITORIAL_PDF_LOCAL_PREVIEW_ENABLED:'false',ARTICLE_PUBLISHER_ENABLED:'false',PATIENT_ACCESS_SHORT_LINKS_ENABLED:'false',
    FARA_PAYAMAK_USERNAME:'',FARA_PAYAMAK_API_KEY:'',MAIL_MAILER:'log',RUN_MIGRATIONS:'false',CACHE_LARAVEL:'false'};
  const graph={name:ns,services:{
    database:service('database',a.mysql_image_sha256,{env_file:[owner+'/mysql.env'],networks:['private'],volumes:['database:/var/lib/mysql']}),
    redis:service('redis',a.redis_image_sha256,{networks:['private'],command:['redis-server','--appendonly','yes'],volumes:['redis:/data']}),
    app:service('app',a.app_image_sha256,{env_file:[owner+'/runtime.env'],environment:runtime,networks:['private'],
      volumes:['storage:/var/www/storage'],depends_on:['database','redis']}),
    gateway:service('gateway',a.gateway_image_sha256,{profiles:['private-routing'],networks:['private','edge'],ports:[{target:80,published:String(port),host_ip:'127.0.0.1',protocol:'tcp'}],
      volumes:[{type:'bind',source:owner+'/gateway.conf',target:'/etc/nginx/conf.d/default.conf',read_only:true,bind:{create_host_path:false}},
        {type:'bind',source:owner+'/panel',target:'/var/www/panel',read_only:true,bind:{create_host_path:false}},'storage:/var/www/storage:ro'],depends_on:['app']})},
    networks:{private:{name:ns+'_private',internal:true,labels},edge:{name:ns+'_edge',labels}},
    volumes:{database:{name:ns+'_database',labels},storage:{name:plan.storage,labels},redis:{name:plan.cache,labels}}};
  return {plan_sha256:d,run_id:plan.run_id,tenant_id:plan.tenant_id,namespace:ns,owner_root:owner,
    panel_manifest_sha256:a.panel_manifest_sha256,phase:'layout-only',graph};
}

// Inspection-only public entry point. The stage assembler separately checks a
// different independent execution approval; this function still requires B1.
export function buildLayout(plan, receipt, port){
  const layout=describeLayout(plan,port);
  requireMatch(keys(receipt,['run_id','plan_sha256','namespace','tenant_id','operation','expires_at'])
    &&receipt.operation==='inspect'&&receipt.run_id===layout.run_id&&receipt.tenant_id===layout.tenant_id
    &&receipt.plan_sha256===layout.plan_sha256&&receipt.namespace===layout.namespace&&Number.isSafeInteger(receipt.expires_at)
    &&receipt.expires_at>Math.floor(Date.now()/1000));
  return layout;
}