// Run from the candidate checkout. All images must already be local.
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { buildLayout, planDigest } from "../hospital-provisioning/production-resource-layout.mjs";
import { renderPrivateGateway } from "../hospital-provisioning/production-private-gateway.mjs";
import { existsSync, realpathSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";

const [vendor, php, mysql] = process.argv.slice(2);
for (const image of [php, mysql]) assert.match(image, /^sha256:[a-f0-9]{64}$/);
assert.ok(existsSync(vendor + "/autoload.php") && existsSync("tests/Acceptance/production-plan.php"));
const name = "cp-proof-" + randomBytes(7).toString("hex");
const db = name + "-db", app = name + "-app";
const env = { ...process.env, MYSQL_PASSWORD: randomBytes(20).toString("hex"), APP_KEY: "base64:" + randomBytes(32).toString("base64") };
env.DB_PASSWORD = env.MYSQL_PASSWORD;
const artifactBridge=process.argv[5]==="--private-artifact-bridge";
const panelPins={"34c88d5df306da7f106039ff9e240c4cbba35a8ed947c9be3a177c84ab357874":39226483,"3299c5bc2e710d8238bff744f7bdc8186c6407bfed8ee03ce1ab7b1bc019f150":39233090}; const approvedPanelManifest=artifactBridge?createHash("sha256").update(readFileSync(process.argv[8])).digest("hex"):"34c88d5df306da7f106039ff9e240c4cbba35a8ed947c9be3a177c84ab357874";
if(artifactBridge){
  assert.ok(existsSync(process.argv[7])&&existsSync(process.argv[8]));
  assert.ok(Object.hasOwn(panelPins,approvedPanelManifest));
  env.PROOF_PANEL_MANIFEST_SHA256=approvedPanelManifest;
}
const run = (...args) => execFileSync("docker", args, {encoding: "utf8", env, timeout: 120000}).trim();
const ids = [];
const start = (id, ...args) => {
  const token = run("run","--pull","never","-d","--network",name,"--hostname",id,"--name",id,"--label","proof="+name,...args);
  assert.match(token,/^[0-9a-f]{64}$/);
  ids.push(token);
  return token;
};
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
const network = run("network","create","--internal","--label","proof="+name,name);
assert.match(network,/^[0-9a-f]{64}$/);
try {
  const server = start(db,"--tmpfs","/var/lib/mysql:rw,size=768m","-e","MYSQL_RANDOM_ROOT_PASSWORD=yes",
    "-e","MYSQL_DATABASE=plan_proof","-e","MYSQL_USER=proof","-e","MYSQL_PASSWORD",mysql,"--skip-log-bin");
  const client = start(app,"--entrypoint","sleep","--user","0","-w","/proof",
    "--mount","type=bind,src="+realpathSync(vendor)+",dst=/proof/vendor,readonly",
    "-e","APP_KEY","-e","DB_PASSWORD","-e","PROOF_PANEL_MANIFEST_SHA256","-e","APP_ENV=production","-e","APP_DEBUG=false",
    "-e","APP_NAME=PlanProof","-e","APP_URL=https://central.example.test",
    "-e","DB_CONNECTION=mysql","-e","DB_HOST="+db,"-e","DB_USERNAME=proof","-e","DB_DATABASE=plan_proof",
    "-e","CACHE_STORE=array","-e","SESSION_DRIVER=array","-e","QUEUE_CONNECTION=null","-e","MAIL_MAILER=array",
    "-e","LOG_CHANNEL=stderr","-e","PROOF_ID="+name,php,"900");
  run("cp","composer.json",client+":/proof/composer.json");
  for(const dir of ["app","bootstrap","config","database/migrations","database/factories","routes","lang","tests/Acceptance"]){
    if (!existsSync(dir)) continue;
    const target="/proof/"+dir;
    run("exec",client,"mkdir","-p",target);
    run("cp",dir+"/.",client+":"+target);
  }
  run("exec",client,"sh","-ec","mkdir -p /run/checkupino storage/app/private storage/framework/views storage/framework/sessions storage/framework/cache storage/logs bootstrap/cache; chown -R www-data storage bootstrap/cache");
  for(let i=0; ; ++i){
    const ready = run("exec",server,"sh","-c","mysqladmin ping --silent -h 127.0.0.1 >/dev/null 2>&1 && echo ready || true");
    if(ready==="ready") break;
    assert.ok(i<90,"MySQL startup timeout");
    await wait(1000);
  }
  const args = (op,...rest) => ["exec","-u",op==="init"?"0":"www-data",client,"php","tests/Acceptance/production-plan.php",op,...rest];
  const check = (...a) => {
    const result=run(...args(...a));
    assert.equal(result,"PASS "+a[0],result.slice(-240));
    console.log(result);
  };
  check("init");
  run("exec",client,"chown","-R","www-data","bootstrap/cache");
  if (process.argv[5] === "--private-environment-bridge" || artifactBridge) {
    const nodeImage=process.argv[6];
    assert.match(nodeImage,/^sha256:[a-f0-9]{64}$/);
    const data=JSON.parse(run(...args("environment-plan")));
    const layout=buildLayout(data.plan,data.inspection,28101);
    const token=randomBytes(32).toString("hex");
    const sha=v=>createHash("sha256").update(v).digest("hex");
    const issued=Math.floor(Date.now()/1000);
    const binding={run_id:layout.run_id,plan_sha256:layout.plan_sha256,tenant_id:layout.tenant_id,namespace:layout.namespace};
    // Fresh synthetic host-vacancy evidence for the real native PHP authority proof.
    // This is not an actual host inventory acceptance.
    const inventory={purpose:"production-preflight-v1",issued_at:issued,worker_id:randomUUID(),token_sha256:sha(randomBytes(32)),...binding,
      authority:data.plan.authority,generation:data.generation,
      vacant:Object.fromEntries("project containers networks volumes database database_user storage cache app_key_slot catalog_reader media_grant_slot".split(" ").map(k=>[k,true]))};
    const approval={purpose:"production-execution-lease-v1",stage:"materialize-private-files",issued_at:issued,worker_id:randomUUID(),
      token_sha256:sha(token),generation:data.generation,...binding,authority:data.plan.authority,
      preflight_approval_sha256:data.preflight_approval_sha256,layout_sha256:planDigest(layout),inventory_sha256:planDigest(inventory),
      gateway_config_sha256:renderPrivateGateway(data.plan,28101).file_sha256,port:28101};
    const input=JSON.stringify({approval,token});
    const permit=JSON.parse(execFileSync("docker",["exec","-i","-u","www-data",client,"php","tests/Acceptance/production-plan.php","environment-authorize"],
      {input,encoding:"utf8",env,timeout:30000}));
    assert.equal(permit.approval_sha256,planDigest(approval));
    assert.equal(permit.operation,"authorized");
    // No dispatch token or private secret file leaves the disposable Linux writer.
    const writerInput=JSON.stringify({plan:data.plan,approval,permit,inventory});
    const mountArgs=artifactBridge?["-e","CHECKUPINO_LOCAL_NATIVE_ARTIFACT_PROOF=on",
      "--mount","type=bind,src="+realpathSync(process.argv[7])+",dst=/qualified-panel,readonly",
      "--mount","type=bind,src="+realpathSync(process.argv[8])+",dst=/qualified-manifest,readonly"]:[];
    const output=JSON.parse(execFileSync("docker",["run","--rm","--pull","never","--network","none","--read-only","--hostname","cp-file-proof-local",
      "-e","CHECKUPINO_LOCAL_NATIVE_FILE_PROOF=on","--tmpfs","/var/lib/checkupino:rw,mode=0700,size="+(artifactBridge?"192m":"4m"),...mountArgs,
      "--mount","type=bind,src="+realpathSync(".")+",dst=/proof,readonly","-w","/proof", "-i",nodeImage,
      "node","scripts/acceptance/production-environment-bridge-writer.mjs"],{input:writerInput,encoding:"utf8",env,timeout:90000}));
    const result=artifactBridge?output.environment:output;
    assert.equal(result.phase,"private-environment-materialized-only");
    for(const key of ["run_id","tenant_id","namespace","plan_sha256","approval_sha256","layout_sha256","inventory_sha256","gateway_config_sha256","generation","expires_at"])assert.equal(result[key],permit[key]);
    assert.deepEqual(Object.keys(result.file_sha256),["mysql.env","runtime.env"]);
    console.log("PASS native PHP receipt -> Linux writer");
    if(artifactBridge){
      const r=output.artifacts;
      assert.equal(r.phase,"private-artifacts-materialized-only");
      for(const key of ["run_id","tenant_id","namespace","plan_sha256","approval_sha256","layout_sha256","inventory_sha256","gateway_config_sha256","generation","expires_at"])assert.equal(r[key],permit[key]);
      assert.deepEqual(r.environment_file_sha256,result.file_sha256);
      assert.equal(r.panel_manifest_sha256,approvedPanelManifest);assert.equal(r.panel_files,925);assert.equal(r.panel_bytes,panelPins[approvedPanelManifest]);
      console.log("PASS native PHP receipt -> exact 925-file private artifact materialization");
      const proof=output.verification;
      assert.equal(proof.operation,"verified");assert.equal(proof.panel_manifest_sha256,approvedPanelManifest);
      for(const key of ["run_id","tenant_id","namespace","plan_sha256","approval_sha256","layout_sha256","inventory_sha256","gateway_config_sha256","generation","expires_at"])assert.equal(proof[key],permit[key]);
      const recorded=JSON.parse(execFileSync("docker",["exec","-i","-u","www-data",client,"php","tests/Acceptance/production-plan.php","environment-record"],
        {input:JSON.stringify({approval,token,proof}),encoding:"utf8",env,timeout:30000}));
      assert.equal(recorded.operation,"recorded");assert.equal(recorded.proof_sha256,planDigest(proof));assert.equal(recorded.generation,permit.generation+1);
      console.log("PASS independent native readback -> one durable MySQL stage receipt; no activation");
    }
  } else if (process.argv[5] === "--execution-lease-only") {

    check("execution-lease");
  } else if (process.argv[5] === "--preflight-only") {
    check("preflight");
  } else {
    run("exec",client,"cp","/run/checkupino/production-plan.json","/run/checkupino/first.json");
    for(const file of ["bad-db","bad-host","bad-server","bad-projection"]){
      console.log(file); run("exec",client,"cp","/run/checkupino/"+file+".json","/run/checkupino/production-plan.json");
      check("identity");
    }
    run("exec",client,"cp","/run/checkupino/first.json","/run/checkupino/production-plan.json");
    check("reject");
    const worker = (actor,key,slot) => new Promise((resolve,reject)=>{
      const sub=spawn("docker",args("race",actor,key,slot),{stdio:["ignore","pipe","inherit"]});
      let data=""; sub.stdout.on("data",b=>{data+=b});
      sub.on("close",code=>code===0?resolve(data.trim()):reject(Error("Race process failed")));
      sub.on("error",reject);
    });
    for(const same of [true,false]){
      const key=randomUUID();
      const results=await Promise.all([worker("a",key,"left"), worker(same?"a":"b",same?key:randomUUID(),"right")]);
      assert.deepEqual(results.sort(),same?["200","201"]:["201","409"]);
      console.log(same?"identical":"competing",results.join("/"));
      check("verify",same?"first":"last");
      if (same) {
        // A second, independent approved hostname without deleting the first reservation.
        run("exec","-u","0",client,"cp","/run/checkupino/second.json","/run/checkupino/production-plan.json");
      }
    }
  }
} finally {
  for (const id of ids.reverse()) run("rm","-f","-v",id);
  run("network","rm",network);
  console.log("Removed disposable resources");
}
