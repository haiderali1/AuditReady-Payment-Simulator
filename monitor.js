const el = id => document.getElementById(id);
let epoch = 0, timer, failures = 0, passes = 0, incident = false, changing = false;
async function select(load) {
  if (changing) return;
  const token = el('control-token').value;
  const message = el('control-message');
  if (token.length < 32) {
    message.textContent = 'Enter the demo control token (at least 32 characters).';
    el('control-token').focus();
    return;
  }
  changing = true;
  for (const id of ['stage1', 'stage2', 'normal']) el(id).disabled = true;
  message.textContent = 'Changing shared simulator load…';
  try {
    const response = await fetch('/demo/load', {
      method: 'POST', headers: {'Content-Type':'application/json', Authorization:'Bearer '+token},
      body: JSON.stringify({load})
    });
    if (response.status === 403) {
      message.textContent = 'Token rejected. Check the Render DEMO_CONTROL_TOKEN value.';
      return;
    }
    if (!response.ok) throw Error();
    message.textContent = 'Shared load set to ' + load + '. Checking health and payments.';
    failures = passes = 0; incident = false; restart();
  } catch {
    message.textContent = 'Unable to change shared load. Check the service and try again.';
  } finally {
    changing = false;
    for (const id of ['stage1', 'stage2', 'normal']) el(id).disabled = false;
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
function assessProbes(health, payment, reason) {
  if (health===503 && payment===503 && reason==='OOMKilled')
    return ['Memory fault', 'Not evaluated · memory failure'];
  if (health===200 && payment===504 && reason==='GatewayTimeout')
    return ['No memory fault', 'Gateway timeout'];
  if (health===200 && payment===200)
    return ['No memory fault', 'No gateway fault'];
  return ['Unclassified', 'Unclassified'];
}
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
    const [memoryAssessment,gatewayAssessment] = assessProbes(health.status,payment.status,receipt.reason);
    el('memory-assessment').textContent = memoryAssessment;
    el('gateway-assessment').textContent = gatewayAssessment;
    el('stamp').textContent = 'Revision '+data.revision+' · Load '+data.load+' · Checked '+new Date().toLocaleTimeString();
  } catch {
    if (id !== epoch) return;
    failures = passes = 0;
    el('status').textContent = 'Waiting for service';
    el('detail').textContent = 'The service may be waking up or deploying. Retrying automatically.';
    for (const key of ['memory','health','payment','stamp','memory-assessment','gateway-assessment']) el(key).textContent = '—';
  }
  if (id === epoch) timer = setTimeout(()=>check(id),5000);
}
restart();
