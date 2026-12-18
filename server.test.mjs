import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,unlinkSync,rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {start} from './server.mjs';

async function setup(t){
  const folder=mkdtempSync(join(tmpdir(),'auditready-'));
  const config=join(folder,'values.yaml');
  writeFileSync(config,'resources:\n  limits:\n    memory: 256Mi\n');
  const app=await start({port:0,interval:0,config});
  t.after(()=>{app.close();unlinkSync(config);rmdirSync(folder)});
  const get=path=>fetch(app.origin+path);
  const act=path=>fetch(app.origin+path,{method:'POST',headers:{'X-Demo-Action':'local'}});
  const pay=body=>fetch(app.origin+'/api/payments',{method:'POST',body:JSON.stringify(body),headers:{'Content-Type':'application/json'}});
  return {...app,config,get,act,pay,state:async()=>(await get('/state')).json()};
}

test('two failures open one incident, approved rollout recovers at peak and reset restores baseline',async t=>{
  const {get,state,check,act,config,pay}=await setup(t);
  assert.equal((await state()).phase,'Healthy');
  assert.equal((await pay({amountPaise:10000})).status,200);
  assert.equal((await act('/surge')).status,200);
  assert.equal((await get('/health')).status,503);
  assert.equal((await pay({amountPaise:10000})).status,503);
  await check();assert.equal((await state()).phase,'Suspect');
  assert.equal((await act('/approve')).status,409);
  await check();await check();
  const down=await state();
  assert.equal(down.phase,'Incident');
  assert.equal(down.incident.observed.reason,'OOMKilled');
  assert.equal(down.events.filter(e=>e.message.includes('Incident opened')).length,1);
  assert.equal((await act('/approve')).status,200);
  assert.match(readFileSync(config,'utf8'),/memory: 512Mi/);
  assert.equal((await act('/approve')).status,409);
  await check();assert.equal((await state()).phase,'Verifying');
  await check();const up=await state();
  assert.equal(up.phase,'Healthy');assert.equal(up.incident.open,false);
  assert.equal(up.incident.recovery.demand,384);
  assert.equal(up.incident.recovery.paymentStatus,200);
  assert.equal(up.transactions.length,2);
  await act('/reset');await check();
  assert.equal((await state()).incident,null);
  assert.match(readFileSync(config,'utf8'),/memory: 256Mi/);
});
test('synthetic payments reject malformed amounts and unexpected data',async t=>{
  const {pay,state}=await setup(t);
  for(const input of [null,{}, {amountPaise:0},{amountPaise:1.5},{amountPaise:1,card:'demo'}])
    assert.equal((await pay(input)).status,400);
  assert.deepEqual((await state()).transactions,[]);
});

test('two staged surges recover from 128 to 256 to 512 MiB',async t=>{
  const folder=mkdtempSync(join(tmpdir(),'auditready-stages-'));
  const config=join(folder,'values.yaml');
  writeFileSync(config,'resources:\n  limits:\n    memory: 128Mi\n');
  const app=await start({port:0,interval:0,config});
  t.after(()=>{app.close();unlinkSync(config);rmdirSync(folder)});
  const act=path=>fetch(app.origin+path,{method:'POST',headers:{'X-Demo-Action':'local'}});
  for (const [demand,limit] of [[192,256],[384,512]]) {
    assert.equal((await act('/surge')).status,200);
    await app.check(); await app.check();
    const failed=await (await fetch(app.origin+'/state')).json();
    assert.equal(failed.phase,'Incident'); assert.equal(failed.demand,demand);
    assert.equal((await act('/approve')).status,200);
    await app.check(); await app.check();
    const recovered=await (await fetch(app.origin+'/state')).json();
    assert.equal(recovered.phase,'Healthy'); assert.equal(recovered.limit,limit);
    assert.equal(recovered.incident.recovery.demand,demand);
  }
});
test('control requests require local header, host and matching origin',async t=>{
  const {origin,get}=await setup(t);
  assert.equal((await get('/surge')).status,404);
  assert.equal((await fetch(origin+'/surge',{method:'POST'})).status,403);
  assert.equal((await fetch(origin+'/surge',{method:'POST',headers:{Origin:'https://example.org','X-Demo-Action':'local'}})).status,403);
});
test('approval preserves unexpected external edits',async t=>{
  const {config,act,check}=await setup(t);
  await act('/surge');await check();await check();
  writeFileSync(config,'custom');
  assert.equal((await act('/approve')).status,500);
  assert.equal(readFileSync(config,'utf8'),'custom');
});

test('dashboard loads and automatic probes recover without manually calling check',async t=>{
  const folder=mkdtempSync(join(tmpdir(),'auditready-'));
  const config=join(folder,'values.yaml');
  writeFileSync(config,'resources:\n  limits:\n    memory: 256Mi\n');
  const app=await start({port:0,interval:100,config});
  t.after(()=>{app.close();unlinkSync(config);rmdirSync(folder)});
  const read=async path=>(await fetch(app.origin+path)).text();
  const [html,script,css]=await Promise.all(['/','/app.js','/style.css'].map(read));
  assert.match(html,/Trigger memory surge/);
  assert.match(css,/\.grid/);
  for(const [,id] of script.matchAll(/el\('([a-z]+)'\)/g))assert.ok(html.includes('id="'+id+'"'),id);
  const until=async phase=>{
    for(let i=0;i<50;i++){
      const state=JSON.parse(await read('/state'));
      if(state.phase===phase)return state;
      await new Promise(ok=>setTimeout(ok,50));
    }
    assert.fail('Monitor failed to reach '+phase);
  };
  const act=path=>fetch(app.origin+path,{method:'POST',headers:{'X-Demo-Action':'local'}});
  await act('/surge');await until('Incident');await act('/approve');
  const state=await until('Healthy');
  assert.equal(state.incident.recovery.demand,384);
  assert.equal(state.incident.observed.status,503);
  assert.equal(state.incident.recovery.status,200);
});
