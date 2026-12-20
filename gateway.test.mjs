import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {service} from './cloud.mjs';

for (const timeout of [500,5]) test('Gateway timeout '+timeout+'ms keeps health independent',async t=>{
  const server=service(512,{gatewayTimeoutMs:timeout}).listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  const health=await fetch(origin+'/health?load=peak');
  const payment=await fetch(origin+'/api/payments?load=peak',{method:'POST'});
  const receipt=await payment.json();
  assert.equal(health.status,200);
  assert.equal(payment.status,timeout===5?504:200);
  assert.equal(receipt.reason,timeout===5?'GatewayTimeout':'Ready');
  assert.equal(receipt.gatewayTimeoutMs,timeout);
  assert.equal(receipt.simulatedGatewayLatencyMs,100);
});

test('Memory failure remains distinct from gateway timeout',async t=>{
  const server=service(128,{gatewayTimeoutMs:5}).listen(0,'127.0.0.1');
  await once(server,'listening');t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  // The simulator must ignore caller-supplied load overrides.
  const payment=await fetch(origin+'/api/payments?load=stage1',{method:'POST'});
  assert.equal(payment.status,504);
  assert.equal((await payment.json()).reason,'GatewayTimeout');
});

test('Reject invalid gateway timeout configuration',()=>{
  for(const gatewayTimeoutMs of [0,-1,1.5,'5',10001])
    assert.throws(()=>service(512,{gatewayTimeoutMs}),/Invalid gateway timeout/);
});
