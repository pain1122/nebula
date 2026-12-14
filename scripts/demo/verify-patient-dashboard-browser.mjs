// Read-only native preview acceptance; business mutations are blocked in the browser.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';

assert.equal(process.argv.length,2,'No arbitrary targets/accounts accepted.');
const root=process.cwd(), local=path.join(root,'.local','phone-demo');
const quick=await fetch('http://127.0.0.1:20241/quicktunnel',{signal:AbortSignal.timeout(5000)}).then(r=>r.json());
assert.match(quick.hostname,/^[a-z0-9-]+\.trycloudflare\.com$/);
const origin='https://'+quick.hostname;
const state=JSON.parse(fs.readFileSync(path.join(local,'restore.json'),'utf8'));
assert.ok(state.applied.SANCTUM_STATEFUL_DOMAINS.split(',').includes(quick.hostname),'Current preview hostname differs.');
const served=await fetch('http://127.0.0.1:8090/panel/',{signal:AbortSignal.timeout(5000)}).then(r=>r.text());
assert.equal(served,fs.readFileSync(path.join(local,'panel','index.html'),'utf8'),'Local preview root differs.');
const actorProbe=spawnSync('docker',['exec','-i','--user','www-data','checkupino_app','php'],{encoding:'utf8',windowsHide:true,timeout:20000,input:`<?php
require '/var/www/vendor/autoload.php';$app=require '/var/www/bootstrap/app.php';$app->make(Illuminate\\Contracts\\Console\\Kernel::class)->bootstrap();
$u=App\\Models\\User::where('email','patient@checkupino.test')->first();
if(!$u || (int)$u->id!==4 || !$u->permitsAuthentication() || $u->roles()->pluck('name')->all()!==['patient'])throw new RuntimeException('Original synthetic patient mismatch; protected/other accounts refused.');
echo 'synthetic-patient-4';`});
assert.equal(actorProbe.status,0,'Read-only synthetic account admission failed.');assert.equal(actorProbe.stdout.trim(),'synthetic-patient-4');
const chrome=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(p=>fs.existsSync(p));
assert.ok(chrome,'Installed Chrome required; no install is attempted.');
const profile=fs.mkdtempSync(path.join(local,'dashboard-browser-'));
const child=spawn(chrome,['--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'],{windowsHide:true,stdio:'ignore'});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const pending=new Map(),apiReads=[],blocked=[];let ws,seq=0,authenticated=false;
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(new Error('CDP command timeout: '+method));},25000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});assert.ok(!r.exceptionDetails,'Browser expression failed.');return r.result.value;};
const wait=async expression=>{const until=Date.now()+35000;while(Date.now()<until){if(await evaluate(`Boolean(${expression})`))return;await delay(150);}throw Error('Native UI readiness timeout.');};
const click=async expression=>{let point=null,prior=null;const until=Date.now()+5000;while(Date.now()<until){const value=await evaluate(`(()=>{const e=${expression};if(!e||e.disabled)return null;e.scrollIntoView({block:'center',behavior:'instant'});const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return e.contains(document.elementFromPoint(x,y))?{x,y}:null;})()`);if(value&&prior&&Math.abs(value.x-prior.x)<1&&Math.abs(value.y-prior.y)<1){point=value;break;}prior=value;await delay(100);}if(!point){const diagnostic=await evaluate(`(()=>{const e=${expression};if(!e)return {targetFound:false,categoryLinks:document.querySelectorAll('a[href*="category_id"]').length};const r=e.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return{targetFound:true,rectangle:{x:r.x,y:r.y,width:r.width,height:r.height},hitTag:hit?.tagName,hitClass:hit?.className,bodyOverflow:document.body.style.overflow};})()`);throw Error('Native control blocked: '+JSON.stringify(diagnostic));}await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});};
const copies=Object.fromEntries(['en','fa'].map(lang=>[lang,JSON.parse(fs.readFileSync(`frontend/src/locales/${lang}.json`,'utf8'))]));
const results=[],runStamp=Date.now();
try {
  for(let i=0;i<100&&!fs.existsSync(path.join(profile,'DevToolsActivePort'));i++)await delay(100);
  const port=fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split('\n')[0];
  const pages=await fetch(`http://127.0.0.1:${port}/json/list`).then(r=>r.json());
  ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
  ws.addEventListener('message',event=>{const m=JSON.parse(String(event.data));if(m.id){const p=pending.get(m.id);if(p){clearTimeout(p.timer);pending.delete(m.id);m.error?p.reject(new Error('CDP rejected '+m.error.code)):p.resolve(m.result);}return;}
    if(m.method==='Network.requestWillBeSent'){const u=new URL(m.params.request.url);if(u.origin===origin&&u.pathname.startsWith('/api/'))apiReads.push({path:u.pathname,query:u.search,method:m.params.request.method});}
    if(m.method==='Fetch.requestPaused'){const r=m.params.request;if(!['GET','HEAD'].includes(r.method)){blocked.push(new URL(r.url).pathname);void send('Fetch.fulfillRequest',{requestId:m.params.requestId,responseCode:403,body:''});}else void send('Fetch.continueRequest',{requestId:m.params.requestId});}
  });
  await send('Page.enable');await send('Runtime.enable');await send('Network.enable');
  await send('Fetch.enable',{patterns:[{urlPattern:origin+'/api/*',requestStage:'Request'}]});
  await send('Page.navigate',{url:origin+'/panel/login'});
  await wait(`location.origin===${JSON.stringify(origin)}&&document.readyState==='complete'`);
  const raw=fs.readFileSync('.env','utf8').match(/^DEMO_SEED_PASSWORD=(.*)$/m)?.[1].trim().replace(/^(['"])(.*)\1$/,'$2')||'Password123!';
  const credentials={email:'patient@checkupino.test',password:raw};
  const status=await evaluate(`(async()=>{await fetch('/sanctum/csrf-cookie',{credentials:'same-origin',headers:{Accept:'application/json'}});const c=document.cookie.split('; ').find(c=>c.startsWith('XSRF-TOKEN='));if(!c)return 0;const r=await fetch('/login',{method:'POST',credentials:'same-origin',headers:{Accept:'application/json','Content-Type':'application/json','X-XSRF-TOKEN':decodeURIComponent(c.slice('XSRF-TOKEN='.length))},body:JSON.stringify(${JSON.stringify(credentials)})});return r.status;})()`);
  assert.equal(status,200,'Ordinary synthetic login failed.');authenticated=true;
  for(const lang of ['en','fa'])for(const width of [1440,390]){
    await send('Emulation.setDeviceMetricsOverride',{width,height:width===390?844:1000,deviceScaleFactor:1,mobile:width===390});
    await evaluate(`localStorage.setItem('checkupino.locale.v1',${JSON.stringify(lang)})`);
    await send('Page.navigate',{url:origin+'/panel/'});
    const title=JSON.stringify(copies[lang]['patientArticles.saved']);
    await wait(`document.documentElement.lang===${JSON.stringify(lang)}&&[...document.querySelectorAll('h2')].some(e=>e.textContent===${title})&&document.querySelector('.swiper')`);
    const geometry=await evaluate(`(()=>{const main=document.querySelector('.page-content .col-xl-8').getBoundingClientRect(),side=document.querySelector('.page-content .col-xl-4').getBoundingClientRect();return{width:innerWidth,documentWidth:document.documentElement.scrollWidth,dir:document.documentElement.dir,sliders:document.querySelectorAll('.swiper').length,hasActivity:[...document.querySelectorAll('h2')].some(e=>e.textContent===${JSON.stringify(copies[lang]['profileOverview.activity'])}),hasMedicalColumn:[...document.querySelectorAll('.page-content th')].some(e=>e.textContent===${JSON.stringify(copies[lang]['medical.title'])}),stacked:side.top>main.top+100};})()`);
    assert.ok(geometry.documentWidth<=geometry.width+2,'Native page overflows horizontally.');assert.equal(geometry.dir,lang==='fa'?'rtl':'ltr');assert.equal(geometry.hasActivity,false);assert.equal(geometry.hasMedicalColumn,false);assert.equal(geometry.stacked,width===390);
    assert.ok(!await evaluate(`!!document.querySelector('.offcanvas.show')`),'Customizer opened automatically.');
    const file=`docs/deployment/evidence/patient-dashboard-${lang}-${width}-${runStamp}.png`;
    const screenshot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});fs.writeFileSync(file,Buffer.from(screenshot.data,'base64'));
    const label=JSON.stringify(copies[lang]['clinicalHome.myInformation']);
    await click(`[...document.querySelectorAll('button')].find(e=>e.textContent.trim()===${label})`);
    await wait(`document.querySelector('dialog[open] #patient-health')`);
    await wait(`document.querySelector('dialog[open] #patient-health .btn-primary')`);
    await click(`document.querySelector('dialog[open] .btn-close')`);
    await wait(`!document.querySelector('dialog[open]')`);
    await click(`document.querySelector('a[href*="/my/articles?category_id="]')`);
    await wait(`location.pathname==='/panel/my/articles'&&new URLSearchParams(location.search).has('category_id')&&document.querySelector('.blog-grid-card')`);
    results.push({language:lang,width,...geometry,profile_modal_open_close:true,category_archive:true,capture:file});
  }
  assert.deepEqual(blocked,[],'Unexpected business mutation attempted by the page.');
  const receipt={acceptance:'read_only_native_preview_passed',checked_at:new Date().toISOString(),origin,cohorts:results,api_read_count:apiReads.length,business_writes_blocked:true,limits:'Ordinary synthetic login/logout; read-only live dashboard/category archive/modal. Positive bookmarks/profile/health saves and MySQL bookmark concurrency remain separate.'};
  fs.writeFileSync(`docs/deployment/evidence/patient-dashboard-browser-${runStamp}.json`,JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({acceptance:receipt.acceptance,cohorts:results.length,api_reads:apiReads.length,business_writes:0}));
} catch(error) {
  fs.writeFileSync(`docs/deployment/evidence/patient-dashboard-browser-failed-${runStamp}.json`,JSON.stringify({acceptance:'failed',checked_at:new Date().toISOString(),completed_cohorts:results,blocked_business_requests:blocked,error_class:error?.constructor?.name??'Error',scope:'No positive mutation or completed browser acceptance claim.'},null,2)+'\n',{flag:'wx'});
  throw error;
} finally {
  if(authenticated&&ws?.readyState===WebSocket.OPEN){try{await evaluate(`(async()=>{const c=document.cookie.split('; ').find(c=>c.startsWith('XSRF-TOKEN='));if(c)await fetch('/logout',{method:'POST',credentials:'same-origin',headers:{Accept:'application/json','X-XSRF-TOKEN':decodeURIComponent(c.slice('XSRF-TOKEN='.length))}});})()`);}catch{/* Browser shutdown leaves no shared client profile. */}}
  ws?.close();child.kill();
}
