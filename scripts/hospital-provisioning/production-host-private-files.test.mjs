import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fixture} from './production-private-environment.fixture.mjs';
import {planDigest} from './production-resource-layout.mjs';
import {dispatchPrivateFiles} from './production-host-private-files.mjs';
const hash=v=>createHash('sha256').update(v).digest('hex');
function setup(){
 const f=fixture(),token='a'.repeat(64);f.approval.token_sha256=hash(token);const pin=planDigest(f.approval);f.permit.approval_sha256=pin;
 const input={app:hash('central-app-id'),db:hash('central-db-id'),plan:f.plan,approval:f.approval,inventory:f.inventory,token};
 const calls=[];let generation=f.inventory.generation;
 const ops={lock:(ns,fn)=>{calls.push('lock');assert.equal(ns,f.plan.namespace);return fn();},inspect:p=>{calls.push('inspect');assert.equal(p.app,input.app);assert.equal(p.db,input.db);return {...f.inventory,issued_at:Math.floor(Date.now()/1000),generation};},
  lease:(action,body,approvedPin,id)=>{calls.push(action);assert.equal(approvedPin,pin);assert.equal(id,input.app);assert.equal(body.token,token);generation++;return {...f.permit,operation:action==='claim'?'claimed':'authorized',generation};},environment:()=>calls.push('environment'),artifacts:()=>calls.push('artifacts'),verify:()=>{calls.push('verify');return {...f.permit,operation:'verified'};}};
 return {input,pin,ops,calls,f};
}
test('fresh independent inventory and two PHP lease steps precede both writers and readback',()=>{const s=setup();assert.equal(dispatchPrivateFiles(s.input,s.pin,s.ops).operation,'verified');assert.deepEqual(s.calls,['lock','inspect','claim','inspect','authorize','environment','artifacts','verify']);});
test('wrong independent pin refuses before lock',()=>{const s=setup();assert.throws(()=>dispatchPrivateFiles(s.input,hash('wrong'),s.ops),/refused/);assert.deepEqual(s.calls,[]);});
test('wrong fresh generation refuses before claim',()=>{const s=setup();s.ops.inspect=()=>({...s.input.inventory,generation:99});assert.throws(()=>dispatchPrivateFiles(s.input,s.pin,s.ops),/refused/);assert.deepEqual(s.calls,['lock']);});
test('changed inventory after claim refuses before authorization or files',()=>{const s=setup(),orig=s.ops.inspect;let count=0;s.ops.inspect=p=>{const r=orig(p);if(++count===2)r.vacant={...r.vacant,storage:false};return r;};assert.throws(()=>dispatchPrivateFiles(s.input,s.pin,s.ops),/refused/);assert.deepEqual(s.calls,['lock','inspect','claim','inspect']);});
test('forged permit refuses before writes',()=>{const s=setup(),orig=s.ops.lease;s.ops.lease=(...a)=>{const r=orig(...a);if(a[0]==='authorize')r.generation++;return r;};assert.throws(()=>dispatchPrivateFiles(s.input,s.pin,s.ops),/refused/);assert.deepEqual(s.calls,['lock','inspect','claim','inspect','authorize']);});
test('failed environment writer does not invoke artifact writer, record, or retry',()=>{const s=setup();s.ops.environment=()=>{s.calls.push('environment');throw Error('frozen');};assert.throws(()=>dispatchPrivateFiles(s.input,s.pin,s.ops),/frozen/);assert.deepEqual(s.calls,['lock','inspect','claim','inspect','authorize','environment']);});
