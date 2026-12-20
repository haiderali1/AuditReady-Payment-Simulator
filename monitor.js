const el = id => document.getElementById(id);
let epoch = 0, timer, failures = 0, passes = 0, incident = false, token = '';
async function select(load) {
  if (!token) token = window.prompt('Enter the demo control token') || '';
  if (!token) return;
  try {
    const response = await fetch('/demo/load', {
      method: 'POST', headers: {'Content-Type':'application/json', Authorization:'Bearer '+token},
      body: JSON.stringify({load})
    });
    if (!response.ok) throw Error();
    failures = passes = 0; incident = false; restart();
  } catch {
    token = '';
    el('detail').textContent = 'Unable to change shared load. Check the demo control token.';
  }
}
function restart() {
  clearTimeout(timer); epoch++;
  if (!document.hidden) check(epoch);
}
el('stage1').onclick = () => select('stage1');
el('stage2').onclick = () => select('stage2');
el('normal').onclick = () => select('normal');
document.addEventListener('visibilitychange', restart);
async function check(id) {
  try {
    const signal = AbortSignal.timeout(15000);
    const [health, payment] = await Promise.all([
      fetch('/health',{signal}), fetch('/api/payments',{method:'POST',signal})
    ]);
    const data = await health.json(), receipt = await payment.json();
    if (id !== epoch) return;
    if (!data.simulated || !receipt.simulated || data.revision !== receipt.revision ||
        data.load !== receipt.load || ![200,503].includes(health.status) ||
        ![200,503,504].includes(payment.status)) throw Error();
    const ok = health.ok && payment.ok;
    failures = ok ? 0 : failures+1; passes = ok ? passes+1 : 0;
    if (failures >= 2) incident = true;
    if (passes >= 2) incident = false;
    el('status').dataset.alert = String(incident || !ok);
    el('status').textContent = !ok ? (incident ? 'Incident open · '+receipt.reason : 'First failed probe') :
      incident ? 'Verifying recovery' : 'Healthy · '+data.load;
    el('detail').textContent = payment.status === 504 ? 'The synthetic gateway timed out.' :
      !health.ok ? 'Demand exceeds the memory limit.' : 'Memory demand fits within the configured limit.';
    el('memory').textContent = data.demand+' / '+data.limit+' MiB';
    el('health').textContent = 'HTTP '+health.status;
    el('payment').textContent = 'HTTP '+payment.status;
    el('stamp').textContent = 'Revision '+data.revision+' · Load '+data.load+' · Checked '+new Date().toLocaleTimeString();
  } catch {
    if (id !== epoch) return;
    failures = passes = 0;
    el('status').textContent = 'Waiting for service';
    el('detail').textContent = 'The service may be waking up or deploying. Retrying automatically.';
    for (const key of ['memory','health','payment','stamp']) el(key).textContent = '—';
  }
  if (id === epoch) timer = setTimeout(()=>check(id),5000);
}
restart();
