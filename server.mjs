import http from 'node:http';
import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {execFile} from 'node:child_process';

const file=name=>fileURLToPath(new URL(name,import.meta.url));
const yaml=n=>'resources:\n  limits:\n    memory: '+n+'Mi\n';
const assets={'/':['index.html','text/html'],'/style.css':['style.css','text/css'],'/app.js':['app.js','text/javascript']};
export async function start({port=4317,config=file('values.yaml'),interval=2000}={}){
  function readLimit(){
    const raw=readFileSync(config,'utf8').replaceAll('\r','').trimEnd();
    const n=[128,256,512].find(x=>yaml(x).trimEnd()===raw);
    if(!n)throw Error('Expected demo values.yaml with memory 128Mi, 256Mi or 512Mi');
    return n;
  }
  let limit=readLimit(),surge=false,surgeDemand=0,revision=1,epoch=0,origin,busy=false;
  const initialLimit=limit;
  let phase='Starting',incident=null,failed=0,passed=0;
  const events=[],samples=[],transactions=[];
  function log(message){
    events.unshift({at:Date.now(),message});
    if(events.length>40)events.pop();
  }
  // Model the working set, never allocate the simulated memory.
  function health(){
    const demand=surge?surgeDemand:80;
    return {limit,demand,surge,revision,reason:demand>limit?'OOMKilled':'Ready'};
  }
  function apply(next){
    if(readLimit()!==limit)throw Error('File changed. Restart to reload values.yaml.');
    if(next!==limit){
      const temp=config+'.'+process.pid+'.tmp';
      writeFileSync(temp,yaml(next),{flag:'wx'});
      renameSync(temp,config);
      limit=next;revision++;
    }
    epoch++;
  }
  const server=http.createServer(async(req,res)=>{
    const send=(data,status=200,type='application/json')=>{
      res.writeHead(status,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; base-uri 'none'"});
      res.end(typeof data==='string'?data:JSON.stringify(data));
    };
    const path=req.url;
    if('http://'+req.headers.host!==origin || (req.headers.origin && req.headers.origin!==origin))return send({},403);
    try{
      if(req.method==='GET'){
        if(Object.hasOwn(assets,path)){
          const [name,type]=assets[path];return send(readFileSync(file(name),'utf8'),200,type);
        }
        if(path==='/health')return send(health(),health().reason==='Ready'?200:503);
        if(path==='/version')return send({service:'payments',revision});
        if(path==='/api/transactions')return send(transactions);
        if(path==='/state')return send({...health(),phase,incident,samples,events,transactions,interval});
        return send({},404);
      }
      if(req.method!=='POST')return send({},405);
      if(path==='/api/payments'){
        if(req.headers['content-type']!=='application/json')return send({},415);
        let raw='';
        for await(const chunk of req){raw+=chunk;if(raw.length>512)return send({},413)}
        let data;
        try{data=JSON.parse(raw)}catch{return send({},400)}
        const amount=data?.amountPaise;
        if(!Number.isSafeInteger(amount)||amount<1||amount>1000000||Object.keys(data).length!==1)
          return send({error:'Use only amountPaise from 1 to 1000000.'},400);
        const ok=health().reason==='Ready';
        const tx={at:Date.now(),amountPaise:amount,ok,code:ok?'APPROVED':'OOMKilled'};
        if(req.headers['x-demo-probe']!=='1'){
          transactions.unshift(tx);if(transactions.length>20)transactions.pop();
          log('Test payment '+(ok?'approved · HTTP 200':'failed · HTTP 503'));
        }
        return send(tx,ok?200:503);
      }
      if(req.headers['x-demo-action']!=='local')return send({},403);
      if(path==='/surge'){
        if(![128,256].includes(limit)||incident?.open||phase!=='Healthy'||(surge&&limit===128))return send({error:'Wait for recovery or reset before another surge.'},409);
        surge=true;surgeDemand=limit===128?192:384;incident=null;failed=passed=0;
        epoch++;log('Traffic surge · demand rose to '+surgeDemand+' MiB');
      }else if(path==='/approve'){
        if(!incident?.open||incident.observed.reason!=='OOMKilled'||!surge||![128,256].includes(limit))
          return send({error:'No confirmed memory incident.'},409);
        const previous=limit,next=limit===128?256:512;
        apply(next);incident.change={at:Date.now(),from:previous+'Mi',to:next+'Mi',revision};
        log('Operator approved '+next+'Mi · simulated rollout r'+revision);
      }else if(path==='/reset'){
        apply(initialLimit);surge=false;surgeDemand=0;incident=null;passed=failed=0;phase='Starting';
        events.length=samples.length=transactions.length=0;log('Demo reset · '+initialLimit+'Mi restored');
      }else return send({},404);
      send({ok:true});
    }catch(e){send({error:e.message},500)}
  });
  await new Promise((ok,fail)=>server.once('error',fail).listen(port,'127.0.0.1',ok));
  origin='http://127.0.0.1:'+server.address().port;
  // Only actual HTTP probe results can open or recover an incident.
  async function check(){
    if(busy)return;
    busy=true;
    const generation=epoch;
    let s={at:Date.now(),ok:false,reason:'Unreachable',status:0,paymentStatus:0};
    try{
      const signal=AbortSignal.timeout(1500);
      const [h,p]=await Promise.all([fetch(origin+'/health',{signal}),fetch(origin+'/api/payments',{
        method:'POST',signal,headers:{'Content-Type':'application/json','X-Demo-Probe':'1'},body:'{"amountPaise":10000}'})]);
      const [info,tx]=await Promise.all([h.json(),p.json()]);
      const ok=h.ok&&p.ok&&info.reason==='Ready'&&tx.ok===true;
      s={...s,...info,ok,status:h.status,paymentStatus:p.status,reason:ok?'Ready':info.reason==='OOMKilled'?'OOMKilled':'Probe failed'};
    }catch{}finally{busy=false}
    if(generation!==epoch)return;
    samples.push(s);if(samples.length>48)samples.shift();
    failed=s.ok?0:failed+1;passed=s.ok?passed+1:0;
    if(!s.ok&&failed===1&&!incident?.open)log('First failure · '+s.reason);
    if(failed>=2&&!incident?.open){
      incident={started:s.at,open:true,observed:s};
      log('Incident opened · '+s.reason+' · two failed probes');
    }
    if(incident?.open&&passed>=2){
      incident.open=false;incident.ended=s.at;incident.recovery=s;
      log('Recovery verified · two healthy probes');
    }
    phase=incident?.open?(s.ok?'Verifying':'Incident'):s.ok?'Healthy':'Suspect';
  }
  log('Monitor started · synthetic payments only');
  await check();
  const timer=interval?setInterval(check,interval):null;
  return {origin,check,close(){clearInterval(timer);server.close();server.closeAllConnections()}};
}
if(resolve(process.argv[1]||'')===fileURLToPath(import.meta.url)){
  const demo=await start();
  console.log('AuditReady demo: '+demo.origin+'   Stop with Ctrl+C');
  if(process.platform==='win32' && process.argv.includes('--open')){
    execFile('rundll32.exe',['url.dll,FileProtocolHandler',demo.origin],{windowsHide:true},error=>{
      if(error)console.log('Open the printed local URL in your browser.');
    });
  }
}
