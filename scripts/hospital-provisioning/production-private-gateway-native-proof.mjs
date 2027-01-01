import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {fixture} from './production-private-environment.fixture.mjs';
import {renderPrivateGateway} from './production-private-gateway.mjs';

const appImage='sha256:d86253b141b209400561e6fbd469a18682f30d0ab8ccca05607ab573821319f4';
const gatewayImage='sha256:3cf02dc31cb0ffbec309fca460de905618cce0174f7f965b6edd432ccc2379c3';
const nodeImage='sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e';
const run=(...args)=>execFileSync('docker',args,{encoding:'utf8',timeout:30000}).trim();
const put=(id,path,contents)=>execFileSync('docker',['exec','-i',id,'sh','-ec','cat > "$1"; chmod 644 "$1"','sh',path],
  {input:contents,encoding:'utf8',timeout:30000});
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const index=String.raw`<!doctype html><html><head>
<!--# block name="panel_neutral_appearance" --><title>Neutral</title><!--# endblock -->
<!--# include virtual="/__site_appearance_bootstrap" stub="panel_neutral_appearance" -->
</head><body>private owner panel<script src="/panel/assets/proof.js"></script></body></html>`;

const checker=`import assert from 'node:assert/strict';
import http from 'node:http';
const [domain,foreign]=process.argv.slice(1);
const read=(path,opts={})=>new Promise((resolve,reject)=>{
 const req=http.request({hostname:'gateway',port:80,path,method:opts.method||'GET',headers:{Host:domain,...opts.headers}},r=>{
   let body='';r.setEncoding('utf8');r.on('data',chunk=>body+=chunk);r.on('end',()=>resolve({status:r.statusCode,headers:{get:k=>r.headers[k.toLowerCase()]??null},text:async()=>body,json:async()=>JSON.parse(body)}));
 });req.on('error',reject);req.setTimeout(5000,()=>req.destroy(Error('probe timeout')));req.end(opts.body);
});
for(const path of ['/panel/login','/panel/index.html','/panel/my/articles/example','/panel/']){
 const r=await read(path,{headers:{Cookie:'dummy=synthetic',Authorization:'Bearer synthetic'}});
 assert.equal(r.status,200,path); const body=await r.text();
 const m=[...body.matchAll(/<script id="checkupino-site-bootstrap" type="application\\/json">([^<]+)<\\/script>/g)];
 assert.equal(m.length,1);const p=JSON.parse(m[0][1]);
 assert.equal(p.owner,domain);assert.equal(p.method,'GET');assert.equal(p.query,'');assert.equal(p.cookie,false);assert.equal(p.authorization,false);assert.equal(p.https,'on');
 assert.ok(r.headers.get('cache-control').includes('no-store'));assert.equal(r.headers.get('set-cookie'),null);assert.ok(!body.includes('Neutral'));
}
let r=await read('/panel/assets/proof.js');assert.equal(r.status,200);assert.equal(await r.text(),'proof-'+domain);assert.ok(r.headers.get('cache-control').includes('immutable'));
r=await read('/panel/pdfjs-assets/proof.bcmap');assert.equal(r.status,200);assert.equal(await r.text(),'resource-'+domain);assert.ok(r.headers.get('cache-control').includes('no-cache'));
for(const path of ['/panel/assets/missing.js','/__site_appearance_bootstrap','/index.php','/.env','/storage/private.pdf'])assert.equal((await read(path)).status,404,path);
for(const path of ['/','/panel']){r=await read(path);assert.equal(r.status,302);assert.equal(r.headers.get('location'),'/panel/');}
r=await read('/api/probe?test=1',{method:'POST',headers:{Cookie:'dummy=synthetic',Authorization:'Bearer synthetic','Content-Type':'application/json'},body:'{"probe":true}'});
assert.equal(r.status,200);let p=await r.json();assert.equal(p.owner,domain);assert.equal(p.method,'POST');assert.equal(p.query,'test=1');assert.equal(p.cookie,true);assert.equal(p.authorization,true);assert.equal(p.https,'on');assert.equal(p.body,'{"probe":true}');
assert.equal((await read('/api/auth/me')).status,401);
assert.equal((await read('/up')).status,200);
for(const host of [foreign,'unknown.invalid'])assert.equal((await read('/panel/login',{headers:{Host:host}})).status,404);
console.log('PASS private gateway route/identity/SSI boundary');`;

async function qualify(f,foreign){
  const name='cp-gateway-proof-'+randomBytes(6).toString('hex'),ids=[];
  const layout=renderPrivateGateway(f.plan,28101),domain=f.plan.domain;
  const network=run('network','create','--internal','--label','proof='+name,name);
  try{
    function start(image,alias){
      const id=run('run','--pull','never','-d','--name',name+'-'+alias,'--network',name,'--network-alias',alias,'--label','proof='+name,
        '--entrypoint','sleep',image,'300');ids.push(id);return id;
    }
    const app=start(appImage,'app'),gateway=start(gatewayImage,'gateway');
    // This PHP code is a synthetic routing probe, not the Laravel hospital application.
    const php=String.raw`<?php
$path=parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH);
$owner=`+JSON.stringify(domain)+String.raw`;
$data=['owner'=>$owner,'method'=>$_SERVER['REQUEST_METHOD'],'query'=>$_SERVER['QUERY_STRING']??'','cookie'=>isset($_SERVER['HTTP_COOKIE']),
'authorization'=>isset($_SERVER['HTTP_AUTHORIZATION']),'https'=>$_SERVER['HTTPS']??'','body'=>file_get_contents('php://input')];
if ($path==='/api/site-appearance/bootstrap'){
 header('Content-Type: text/html; charset=UTF-8');header('Cache-Control: no-store');
 echo '<title>'.htmlspecialchars($owner).'</title><script id="checkupino-site-bootstrap" type="application/json">'.json_encode($data,JSON_HEX_TAG|JSON_HEX_AMP|JSON_HEX_APOS|JSON_HEX_QUOT).'</script>';exit;
}
header('Content-Type: application/json');
if ($path==='/api/auth/me')http_response_code(401);
elseif (!in_array($path,['/up','/api/probe'],true))http_response_code(404);
echo json_encode($data);`;
    run('exec',app,'mkdir','-p','/var/www/public');
    put(app,'/var/www/public/index.php',php);
    run('exec','-d',app,'php-fpm','-F');
    let ready=false;
    for(let i=0;i<30;i++){
      try{run('exec',app,'php','-r','$s=@fsockopen("127.0.0.1",9000);exit($s?0:1);');ready=true;break;}catch{await delay(500);}
    }
    assert.ok(ready,'Synthetic FPM readiness');
    run('exec',gateway,'mkdir','-p','/var/www/panel/assets','/var/www/panel/pdfjs-assets');
    put(gateway,'/etc/nginx/conf.d/default.conf',layout.contents);
    put(gateway,'/var/www/panel/index.html',index);
    put(gateway,'/var/www/panel/assets/proof.js','proof-'+domain);
    put(gateway,'/var/www/panel/pdfjs-assets/proof.bcmap','resource-'+domain);
    run('exec',gateway,'nginx','-t');
    run('exec','-d',gateway,'nginx','-g','daemon off;');
    await delay(1200);
    assert.equal(run('run','--rm','--pull','never','--network',name,'--read-only','--entrypoint','node',nodeImage,'--input-type=module','-e',checker,domain,foreign),
      'PASS private gateway route/identity/SSI boundary');
    console.log('PASS isolated owner '+f.plan.namespace);
  }finally{
    for(const id of ids.reverse())run('rm','-f','-v',id);
    run('network','rm',network);
  }
}
const a=fixture(910),b=fixture(920);
assert.notEqual(renderPrivateGateway(a.plan,28101).file_sha256,renderPrivateGateway(b.plan,28101).file_sha256);
assert.throws(()=>renderPrivateGateway({...a.plan,domain:'example.com; return 200;'},28101),/refused/);
assert.throws(()=>renderPrivateGateway(a.plan,28080),/refused/);
await qualify(a,b.plan.domain);
await qualify(b,a.plan.domain);
console.log('PASS two separate native gateway proofs');
