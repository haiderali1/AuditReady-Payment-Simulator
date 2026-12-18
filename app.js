const el=id=>document.getElementById(id);
const text=(id,v)=>el(id).textContent=v;
const clock=at=>new Date(at).toLocaleTimeString('en-GB');
let state, pending=false, offline=false;
function chart(samples){
  const c=document.querySelector('canvas'),w=c.clientWidth,h=c.clientHeight;
  c.width=w*2;c.height=h*2;
  const ctx=c.getContext('2d');ctx.scale(2,2);
  const x=i=>42+(w-50)*(47-samples.length+1+i)/47,y=n=>h-12-n*(h-26)/576;
  ctx.font='11px monospace';
  for(const n of [0,128,256,384,512]){
    ctx.fillStyle='#697d94';ctx.fillText(n,4,y(n)+4);
    ctx.fillStyle='#edf1f7';ctx.fillRect(38,y(n),w-38,1);
  }
  for(const [key,color] of [['limit','#647997'],['demand','#058e80']]){
    ctx.setLineDash(key==='limit'?[6,5]:[]);
    ctx.lineWidth=2;ctx.strokeStyle=color;ctx.beginPath();
    samples.forEach((s,i)=>{
      if(s[key]==null)return;
      if(i&&samples[i-1][key]!=null)ctx.lineTo(x(i),y(samples[i-1][key]));
      else ctx.moveTo(x(i),y(s[key]));
      ctx.lineTo(x(i),y(s[key]));
    });ctx.stroke();
    samples.forEach((s,i)=>{
      if(s[key]==null)return;
      ctx.fillStyle=key==='demand'&&!s.ok?'#de473b':color;
      ctx.beginPath();ctx.arc(x(i),y(s[key]),key==='limit'?1:3,0,Math.PI*2);ctx.fill();
    });
  }
}
function render(s){
  state=s;
  el('brief').disabled=!s.incident;
  const last=s.samples.at(-1),open=s.incident?.open, fixed=s.incident?.change && !open;
  const ready=open&&s.reason==='OOMKilled'&&[128,256].includes(s.limit);
  const next=s.limit===128?256:512;
  text('phase',s.phase);
  el('phase').className=s.phase==='Healthy'?'good':s.phase==='Incident'?'bad':'wait';
  text('summary',s.reason==='OOMKilled'?'Payment requests are failing. Demand exceeds the container limit.':
    s.phase==='Healthy'?'Monitoring availability and synthetic payments every 2 seconds.':'Waiting for the monitor to confirm service health.');
  text('load',s.surge?'PEAK LOAD':'BASELINE');text('demand',s.demand);text('limit','/ '+s.limit+' MiB limit');
  text('time',last?'Last probe '+clock(last.at):'Waiting for probe');
  for(const [id,code] of [['health',last?.status],['payment',last?.paymentStatus]]){
    text(id,code??'—');el(id).className=code===200?'good':last?'bad':'';
  }
  chart(s.samples);text('rev','REVISION '+s.revision);
  text('headline',fixed?'Recovery verified':ready?'OOMKilled · memory limit exceeded':s.surge?'Checking surge':'Monitoring normally');
  text('why',fixed?'The '+s.limit+' MiB limit leaves '+(s.limit-s.demand)+' MiB spare at current demand.':
    ready?s.demand+' MiB demand exceeds '+s.limit+' MiB. Raise the limit to '+next+' MiB and retest at the same load.':
    s.surge?'Two consecutive failed checks are required before a change.':'Trigger a surge to test how a memory limit affects payments.');
  text('before',(ready?'- ':'  ')+'  memory: '+s.limit+'Mi');text('after',ready?'+   memory: '+next+'Mi':'');
  el('approve').disabled=!ready;el('surge').disabled=s.limit===512||!!open||s.phase!=='Healthy';
  text('approve',fixed?s.limit+'Mi applied':'Approve & simulate rollout');
  el('events').replaceChildren(...s.events.map(e=>{
    const li=document.createElement('li'),t=document.createElement('time');t.textContent=clock(e.at);
    li.append(t,e.message);return li;
  }));
}
async function refresh(){
  try{
    const s=await (await fetch('/state',{signal:AbortSignal.timeout(2000)})).json();
    if(offline)text('notice','');offline=false;render(s);
  }catch{offline=true;text('phase','Offline');el('phase').className='bad';text('notice','Local monitor unavailable. Restart the demo.')}
}
async function act(id){
  if(pending)return;
  pending=true;
  try{
    const pay=id==='pay';
    const res=await fetch(pay?'/api/payments':'/'+id,{method:'POST',headers:{'X-Demo-Action':'local','Content-Type':'application/json'},body:pay?'{"amountPaise":10000}':'{}'});
    const data=await res.json();
    text('notice',pay?'₹100 synthetic payment · HTTP '+res.status+' · '+data.code:data.error||'');
    await refresh();
  }catch{text('notice','Request failed. Check the local server.')}
  finally{pending=false}
}
for(const id of ['pay','surge','approve','reset'])el(id).onclick=()=>{
  if(id==='reset'&&!confirm('Clear this demo run and restore the starting limit? Export evidence first if needed.'))return;
  act(id);
};
el('brief').onclick=async()=>{
  if(!state?.incident)return;
  const prompt='Review this synthetic payment incident. Demand is modeled in MiB. Explain the HTTP failures, compare 256Mi and 512Mi limits, describe risks, tests and rollback. Separate observed facts from suggestions. Do not execute changes.\n'+JSON.stringify(state.incident,null,2);
  try{
    await navigator.clipboard.writeText(prompt);
    text('notice','Brief copied. Paste into Gemini or Rovo only if you want an external review. No request sent.');
  }catch{text('notice','Clipboard unavailable. Use Export evidence to save the incident locally.')}
};
el('export').onclick=()=>{
  if(!state)return;
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify({simulation:true,exportedAt:new Date(),...state},null,2)],{type:'application/json'}));
  a.download='payment-incident-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
refresh();setInterval(()=>{if(!pending)refresh()},1000);
