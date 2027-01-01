// Fixed MySQL statements for the central published-only catalog. Never accept SQL
// from the input envelope. Definitions come from the authenticated controller.
import {randomBytes} from 'node:crypto';
import {planDigest} from './production-resource-layout.mjs';

export const views='articles article_versions article_version_terms article_terms article_term_versions article_version_audience_index article_term_localized_labels article_version_media article_media_assets article_import_bindings catalog_readiness'.split(' ');
const ensure=ok=>{if(!ok)throw Error('Catalog SQL refused');};
const q=name=>{ensure(/^[a-z][a-z0-9_]{0,63}$/.test(name));return String.fromCharCode(96)+name+String.fromCharCode(96);};
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const lines=value=>value?value.split('\n'):[];
const same=(a,b)=>planDigest(a)===planDigest(b);

export function projection(sql,plan,statements,approved,create){
  const {database:src,projection_schema:dst}=plan.authority;
  const source=q(src),target=q(dst);
  const definer="'cp_catalog_definer'@'localhost'";
  const author='cp_catalog_definer@localhost';
  const digest=planDigest(statements);
  ensure(src!==dst && statements.length===views.length && statements.every((s,i)=>
    s.startsWith('CREATE SQL SECURITY DEFINER VIEW '+target+'.'+q(views[i])+' AS ')&&!s.includes(';')));
  const schema=sql("SELECT COUNT(*) FROM information_schema.SCHEMATA WHERE LOWER(SCHEMA_NAME)='"+dst+"';");
  const principals=()=>sql("SELECT CONCAT(Host,':',account_locked) FROM mysql.user WHERE User='cp_catalog_definer';");
  const marker=()=>sql("SELECT ATTRIBUTE FROM information_schema.USER_ATTRIBUTES WHERE USER='cp_catalog_definer' AND HOST='localhost';");
  const fresh=schema==='0';
  if(fresh){
    ensure(create && approved===null && principals()==='');
    sql('CREATE DATABASE '+target+' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;');
    sql('CREATE USER '+definer+" IDENTIFIED BY '"+randomBytes(36).toString('hex')+"' ACCOUNT LOCK;");
    for(const table of views.slice(0,-1))sql('GRANT SELECT ON '+source+'.'+q(table)+' TO '+definer+';');
    sql('GRANT SELECT (id,name) ON '+source+'.'+q('users')+' TO '+definer+';');
    for(const [i,statement] of statements.entries()){
      sql(statement.replace('CREATE SQL SECURITY DEFINER VIEW','CREATE DEFINER='+definer+' SQL SECURITY DEFINER VIEW')+';');
      sql('GRANT SELECT ON '+target+'.'+q(views[i])+' TO '+definer+';');
    }
  }else ensure(schema==='1');
  ensure(principals()==='localhost:Y');
  const rows=lines(sql("SELECT TABLE_NAME,DEFINER,SECURITY_TYPE,SHA2(VIEW_DEFINITION,256) FROM information_schema.VIEWS WHERE TABLE_SCHEMA='"+dst+"' ORDER BY TABLE_NAME;"));
  ensure(rows.length===views.length && sql("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='"+dst+"';")==='11');
  const names=[...views].sort();
  rows.forEach((row,i)=>{
    const [name,owner,security,hash]=row.split('\t');
    ensure(name===names[i] && owner===author && security==='DEFINER' && hex(hash));
  });
  const grants=lines(sql('SHOW GRANTS FOR '+definer+';')).sort();
  const snapshot=planDigest({rows,grants,digest});
  if(fresh){
    const attr={creator:planDigest(plan),statements:digest,snapshot};
    sql('ALTER USER '+definer+" ATTRIBUTE '"+JSON.stringify(attr)+"';");
  }
  const stored=JSON.parse(marker());
  ensure(stored.statements===digest && stored.snapshot===snapshot
    && (approved===null?stored.creator===planDigest(plan):approved===snapshot));
  ensure(sql('SELECT ready FROM '+target+'.catalog_readiness;')==='1');
  return snapshot;
}

export function exactReader(grants,account,ip,schema,partial=false){
  ensure(/^cr_[a-f0-9]{28}$/.test(account)&&/^10\.\d+\.\d+\.3$/.test(ip));
  const tick=String.fromCharCode(96),principal=q(account)+'@'+tick+ip+tick;
  const allowed=['GRANT USAGE ON *.* TO '+principal,...views.map(view=>'GRANT SELECT ON '+q(schema)+'.'+q(view)+' TO '+principal)];
  const actual=lines(grants);
  ensure(new Set(actual).size===actual.length && actual.every(row=>allowed.includes(row)) && (partial||actual.length===allowed.length));
}

export function reader(sql,plan,ip,readerHash,mode,password){
  const user=plan.catalog_reader, schema=plan.authority.projection_schema;
  ensure(/^cr_[a-f0-9]{28}$/.test(user)&&/^10\.\d+\.\d+\.3$/.test(ip)&&hex(readerHash));
  const principal="'"+user+"'@'"+ip+"'";
  const attr={run:plan.run_id,plan:planDigest(plan),reader:readerHash};
  const find=()=>sql("SELECT HOST,ATTRIBUTE FROM information_schema.USER_ATTRIBUTES WHERE USER='"+user+"';");
  let row=find();
  if(!row && mode==='revoke')return;
  if(!row){
    ensure(mode==='attach' && hex(password));
    sql('CREATE USER '+principal+" IDENTIFIED BY '"+password+"' ATTRIBUTE '"+JSON.stringify(attr)+"';");
    row=find();
  }
  const parts=row.split('\t');
  ensure(parts.length===2 && parts[0]===ip && same(JSON.parse(parts[1]),attr));
  const grants=()=>sql('SHOW GRANTS FOR '+principal+';');
  exactReader(grants(),user,ip,schema,mode!=='verify');
  if(mode==='revoke'){
    sql('DROP USER '+principal+';');
    ensure(find()==='');
    return;
  }
  if(mode==='attach')for(const view of views)sql('GRANT SELECT ON '+q(schema)+'.'+q(view)+' TO '+principal+';');
  exactReader(grants(),user,ip,schema);
}
