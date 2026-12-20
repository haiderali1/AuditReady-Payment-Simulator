import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInContext, createContext} from 'node:vm';

const source = readFileSync(new URL('./monitor.js', import.meta.url), 'utf8');

function setup(controlStatus = 200) {
  const elements = new Map(), requests = [];
  const element = id => {
    if (!elements.has(id)) elements.set(id, {value:'', textContent:'', dataset:{}, focus() {this.focused=true;}});
    return elements.get(id);
  };
  const context = createContext({
    document:{getElementById:element, addEventListener() {}, hidden:true},
    clearTimeout() {}, setTimeout() {}, AbortSignal,
    fetch:async (url, options) => {
      requests.push({url, options});
      return {ok:controlStatus===200, status:controlStatus};
    }
  });
  runInContext(source, context);
  return {assess:(health,payment,reason)=>Array.from(runInContext('assessProbes('+JSON.stringify(health)+','+JSON.stringify(payment)+','+JSON.stringify(reason)+')',context)), element, requests, select:load=>runInContext('select('+JSON.stringify(load)+')', context)};
}

test('separate memory and gateway assessments for shared probes',()=>{
  const app=setup();
  assert.deepEqual(app.assess(503,503,'OOMKilled'),['Memory fault','Not evaluated · memory failure']);
  assert.deepEqual(app.assess(200,504,'GatewayTimeout'),['No memory fault','Gateway timeout']);
  assert.deepEqual(app.assess(200,200,'Ready'),['No memory fault','No gateway fault']);
  assert.deepEqual(app.assess(500,500,'Unknown'),['Unclassified','Unclassified']);
});

test('missing token focuses the field without changing shared load',async()=>{
  const app=setup();
  await app.select('stage1');
  assert.equal(app.requests.length,0);
  assert.equal(app.element('control-token').focused,true);
  assert.match(app.element('control-message').textContent,/at least 32/);
});

test('rejected token is reported without suppressing controls',async()=>{
  const app=setup(403);
  app.element('control-token').value='x'.repeat(32);
  await app.select('stage1');
  assert.match(app.element('control-message').textContent,/Token rejected/);
  assert.equal(app.element('stage1').disabled,false);
});

test('stage selection sends the token only to the authenticated control route',async()=>{
  const app=setup();
  app.element('control-token').value='x'.repeat(32);
  await app.select('stage1');
  assert.equal(app.requests.length,1);
  assert.equal(app.requests[0].url,'/demo/load');
  assert.equal(app.requests[0].options.headers.Authorization,'Bearer '+'x'.repeat(32));
  assert.equal(JSON.parse(app.requests[0].options.body).load,'stage1');
  assert.match(app.element('control-message').textContent,/Shared load set/);
});
