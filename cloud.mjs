import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const config = read('values.yaml').replaceAll('\r','').trim();
const memory = /^resources:\n  limits:\n    memory: (128|256|512)Mi$/.exec(config);
if (!memory) throw Error('Expected a 128Mi, 256Mi or 512Mi demo limit');
const page = read('cloud.html');
const script = read('monitor.js');
export function service(limit = Number(memory[1])) {
  return createServer((req,res) => {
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
    const payment = req.method==='POST' && path==='/api/payments';
    if(!payment && !(get && path==='/health')) return send(404,{error:'Unknown route'});
    const load = new URLSearchParams(query).get('load');
    // Shared synthetic traffic alternates every ten minutes, even without a browser.
    const peak = load === 'peak' || (load === 'auto' && Math.floor(Date.now()/600000)%2 === 1);
    const demand = load === 'stage1' ? 192 : load === 'stage2' || peak ? 384 : 80;
    const ok = demand<=limit;
    send(ok?200:503,{simulated:true,limit,demand,reason:ok?'Ready':'OOMKilled',
      revision:process.env.RENDER_GIT_COMMIT?.slice(0,8)||'local',
      payment:payment?(ok?'Approved':'Unavailable'):undefined});
  });
}
if(import.meta.main) service().listen(Number(process.env.PORT||3000),'0.0.0.0');
