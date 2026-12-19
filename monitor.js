const el = id => document.getElementById(id);
let load = ['stage1','stage2'].includes(sessionStorage.load) ? sessionStorage.load : 'normal';
let epoch = 0, timer, failures = 0, passes = 0, incident = false;
function select(next) {
  sessionStorage.load = next;
  load = next;
  failures = passes = 0;
  incident = false;
  restart();
}
function restart() {
  clearTimeout(timer);
  epoch++;
  if (!document.hidden) check(epoch);
}
el('stage1').onclick = () => select('stage1');
el('stage2').onclick = () => select('stage2');
el('normal').onclick = () => select('normal');
document.addEventListener('visibilitychange', restart);
async function check(id) {
  const query = '?load=' + load;
  try {
    const signal = AbortSignal.timeout(15000);
    const [health, payment] = await Promise.all([
      fetch('/health'+query,{signal}), fetch('/api/payments'+query,{method:'POST',signal})
    ]);
    const data = await health.json(), receipt = await payment.json();
    if(id !== epoch) return;
    if(!data.simulated || !receipt.simulated || data.revision !== receipt.revision ||
       ![200,503].includes(health.status) || ![200,503,504].includes(payment.status) ||
       (payment.status===504 && (!health.ok || receipt.reason!=='GatewayTimeout'))) throw Error();
    const ok = health.ok && payment.ok;
    failures = ok ? 0 : failures+1;
    passes = ok ? passes+1 : 0;
    if(failures >= 2) incident = true;
    if(passes >= 2) incident = false;
    el('status').dataset.alert = String(incident || !ok);
    el('status').textContent = !ok ? (incident ? 'Incident open · '+receipt.reason : 'First failed probe') :
      incident ? 'Verifying recovery' : load !== 'normal' ? 'Healthy under peak load' : 'Healthy · normal load';
    el('detail').textContent = payment.status===504 ? 'Health is green, but the synthetic gateway timed out. Check the deployed timeout setting.' :
      !health.ok ? 'Demand exceeds the limit. AuditReady can propose the next configured memory level.' :
      'Memory demand fits within the configured limit. Consecutive successful probes: '+passes;
    el('memory').textContent = data.demand+' / '+data.limit+' MiB';
    el('health').textContent = 'HTTP '+health.status;
    el('payment').textContent = 'HTTP '+payment.status;
    el('stamp').textContent = 'Revision '+data.revision+' · Gateway timeout '+receipt.gatewayTimeoutMs+' ms · Checked '+new Date().toLocaleTimeString();
  } catch {
    if(id !== epoch) return;
    failures = passes = 0;
    el('status').textContent = 'Waiting for service';
    el('detail').textContent = 'The service may be waking up or deploying. Retrying automatically.';
    for(const key of ['memory','health','payment','stamp']) el(key).textContent = '—';
  }
  if(id === epoch) timer = setTimeout(()=>check(id),5000);
}
restart();
