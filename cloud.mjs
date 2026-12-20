import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {timingSafeEqual} from 'node:crypto';

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const config = read('values.yaml').replaceAll('\r','').trim();
const memory = /^resources:\n  limits:\n    memory: (128|256|512)Mi$/.exec(config);
if (!memory) throw Error('Expected a 128Mi, 256Mi or 512Mi demo limit');
const page = read('cloud.html');
const script = read('monitor.js');
const gateway = JSON.parse(read('gateway.json'));
function timeoutValue(value) {
  if (!Number.isInteger(value) || value < 1 || value > 10000) throw Error('Invalid gateway timeout');
  return value;
}
export function service(limit = Number(memory[1]), {gatewayTimeoutMs = gateway.timeoutMs, controlToken = process.env.DEMO_CONTROL_TOKEN} = {}) {
  timeoutValue(gatewayTimeoutMs);
  // The demo preserves the working set after a capacity rollout. Operators
  // can still explicitly select normal load from the dashboard.
  let load = limit === 512 ? 'stage2' : limit === 256 ? 'stage1' : 'normal';
  const authorized = header => {
    if (!controlToken || controlToken.length < 32 || typeof header !== 'string') return false;
    const expected = Buffer.from('Bearer '+controlToken), supplied = Buffer.from(header);
    return expected.length === supplied.length && timingSafeEqual(expected,supplied);
  };
  return createServer(async (req,res) => {
    function send(code,body,type='application/json') {
      res.writeHead(code, {'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
        'Content-Security-Policy':"default-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
        'X-Content-Type-Options':'nosniff'});
      res.end(typeof body==='string' ? body : JSON.stringify(body));
    }
    const [path,query] = req.url.split('?');
    const get = req.method==='GET' || req.method==='HEAD';
    if(get && path==='/') return send(200,page,'text/html');
    if(get && path==='/monitor.js') return send(200,script,'text/javascript');
    if(get && path==='/live') return send(200,{alive:true});
    if(req.method==='POST' && path==='/demo/load') {
      if(!authorized(req.headers.authorization)) return send(403,{error:'Demo control authorization required'});
      let body='';
      for await (const chunk of req) {
        body+=chunk;
        if(body.length>100) return send(413,{error:'Request too large'});
      }
      let next;
      try { next=JSON.parse(body).load; } catch { return send(400,{error:'Invalid JSON'}); }
      if(!['normal','stage1','stage2'].includes(next)) return send(400,{error:'Invalid load'});
      load=next;
      return send(200,{load});
    }
    const payment = req.method==='POST' && path==='/api/payments';
    if(!payment && !(get && path==='/health')) return send(404,{error:'Unknown route'});
    // All callers observe the same server-side simulation state. Query
    // parameters cannot force an incident.
    const demand = load === 'stage1' ? 192 : load === 'stage2' ? 384 : 80;
    const memoryOK = demand<=limit;
    // Model a 100 ms gateway response without sleeping or contacting a real gateway.
    const timedOut = payment && memoryOK && gatewayTimeoutMs < 100;
    const ok = memoryOK && !timedOut;
    send(ok?200:timedOut?504:503,{simulated:true,load,limit,demand,reason:timedOut?'GatewayTimeout':memoryOK?'Ready':'OOMKilled',
      revision:process.env.RENDER_GIT_COMMIT?.slice(0,8)||'local',
      ...(payment?{gatewayTimeoutMs,simulatedGatewayLatencyMs:100}:{}),
      payment:payment?(ok?'Approved':'Unavailable'):undefined});
  });
}
if(import.meta.main) service().listen(Number(process.env.PORT||3000),'0.0.0.0');
