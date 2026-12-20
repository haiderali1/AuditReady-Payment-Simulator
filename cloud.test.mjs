import test from 'node:test';
import assert from 'node:assert/strict';
import {service} from './cloud.mjs';
import {once} from 'node:events';
const token='test-only-control-token-01234567890123456789';
test('A capacity rollout retains its demonstrated working set',async t=>{
  for(const [limit,demand] of [[128,80],[256,192],[512,384]]) {
    const server=service(limit,{gatewayTimeoutMs:500}).listen(0,'127.0.0.1');
    await once(server,'listening'); t.after(()=>server.close());
    const response=await fetch('http://127.0.0.1:'+server.address().port+'/health');
    assert.equal((await response.json()).demand,demand);
    assert.equal(response.status,200);
  }
});
for (const limit of [128,256,512]) test('Shared cloud state at '+limit+'Mi',async t=>{
  const server=service(limit,{gatewayTimeoutMs:500,controlToken:token}).listen(0,'127.0.0.1');
  await once(server,'listening'); t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  const select=(load,authorized=true)=>fetch(origin+'/demo/load',{method:'POST',
    headers:{'Content-Type':'application/json',...(authorized?{Authorization:'Bearer '+token}:{})},
    body:JSON.stringify({load})});
  assert.equal((await select('stage2',false)).status,403);
  assert.equal((await select('invalid')).status,400);
  assert.equal((await fetch(origin+'/health?load=stage2')).status,200);
  for(const [load,demand] of [['stage1',192],['stage2',384],['normal',80]]) {
    assert.equal((await select(load)).status,200);
    for(const [path,method] of [['/health','GET'],['/api/payments','POST']]) {
      const response=await fetch(origin+path+'?load=normal',{method});
      const body=await response.json();
      assert.equal(response.status,demand<=limit?200:503);
      assert.equal(body.load,load); assert.equal(body.demand,demand);
    }
  }
  for(const route of ['/approve','/reset','/surge'])
    assert.equal((await fetch(origin+route,{method:'POST'})).status,404);
});
