const el = id => document.getElementById(id);
let peak = sessionStorage.load === 'peak';
let epoch = 0, timer, failures = 0, passes = 0, incident = false;
function select(load) {
  sessionStorage.load = load;
  peak = load === 'peak';
  failures = passes = 0;
  incident = false;
  restart();
}
function restart() {
  clearTimeout(timer);
  epoch++;
  if (!document.hidden) check(epoch);
}
el('peak').onclick = () => select('peak');
el('normal').onclick = () => select('normal');
document.addEventListener('visibilitychange', restart);
async function check(id) {
  const query = peak ? '?load=peak' : '?load=normal';
  try {
    const signal = AbortSignal.timeout(15000);
    const [health, payment] = await Promise.all([
      fetch('/health'+query,{signal}), fetch('/api/payments'+query,{method:'POST',signal})
    ]);
    const data = await health.json(), receipt = await payment.json();
    if(id !== epoch) return;
    if(!data.simulated || !receipt.simulated || data.revision !== receipt.revision ||
       health.status !== payment.status || ![200,503].includes(health.status)) throw Error();
    failures = health.ok ? 0 : failures+1;
    passes = health.ok ? passes+1 : 0;
    if(failures >= 2) incident = true;
    if(passes >= 2) incident = false;
    el('status').dataset.alert = String(incident || !health.ok);
    el('status').textContent = !health.ok ? (incident ? 'Incident open · OOMKilled' : 'First failed probe') :
      incident ? 'Verifying recovery' : peak ? 'Healthy under peak load' : 'Healthy · normal load';
    el('detail').textContent = !health.ok ? 'Peak demand exceeds the limit. Review a change from 256Mi to 512Mi in values.yaml and deploy it with peak load still active.' :
      'Memory demand fits within the configured limit. Consecutive successful probes: '+passes;
    el('memory').textContent = data.demand+' / '+data.limit+' MiB';
    el('health').textContent = 'HTTP '+health.status;
    el('payment').textContent = 'HTTP '+payment.status;
    el('stamp').textContent = 'Revision '+data.revision+' · Checked '+new Date().toLocaleTimeString();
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
