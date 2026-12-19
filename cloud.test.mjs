import test from 'node:test';
import assert from 'node:assert/strict';
import {service} from './cloud.mjs';
import {once} from 'node:events';
for (const limit of [128,256,512]) test('Cloud simulation at '+limit+'Mi',async t=>{
  const server = service(limit,{gatewayTimeoutMs:500}).listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const call = (path,method='GET')=>fetch('http://127.0.0.1:'+server.address().port+path,{method});
  const expected = limit===256?503:200;
  const peakStatus = limit<384?503:200;
  assert.equal((await call('/health?load=peak')).status,peakStatus);
  assert.equal((await call('/api/payments?load=peak','POST')).status,peakStatus);
  assert.equal((await call('/health?load=stage1')).status,limit<192?503:200);
  assert.equal((await call('/api/payments?load=stage1','POST')).status,limit<192?503:200);
  assert.equal((await call('/health?load=stage2')).status,peakStatus);
  for(const route of ['/','/monitor.js','/health','/live']) assert.equal((await call(route)).status,200);
  for(const route of ['/approve','/reset','/surge']) assert.equal((await call(route,'POST')).status,404);
});
