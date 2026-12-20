# AuditReady payment incident lab

Double-click **Start-demo.cmd** on Windows with Node 24 installed, or run `node server.mjs` and visit http://127.0.0.1:4317/. Stop with Ctrl+C. No npm dependencies.

## Demo

1. Wait for Healthy. Test a synthetic ₹100 payment. Both probes return HTTP 200.
2. Click **Trigger memory surge**. Modeled demand rises from 160 to 384 MiB against a 256 MiB limit. Payments return HTTP 503.
3. After two failures, inspect the incident. **Copy AI brief** copies synthetic observations for optional manual review. No AI service is called.
4. Click **Approve & simulate rollout**. This edits the tracked `values.yaml` from 256Mi to 512Mi. Run `git diff -- values.yaml` to inspect it. No automatic commits.
5. Confirm two healthy checks under the same peak load. Export JSON before **Reset demo** clears history and restores 256Mi.

## Design

The Node process serves the dashboard and checks GET /health and POST /api/payments every two seconds. Payments take only amountPaise, a positive integer up to 1000000. GET /version, /api/transactions and /state expose local observations. The latest 48 samples, 20 manual payments and 40 events are kept in memory. Restart clears history and load but preserves the file.

OOMKilled is simulated without exhausting RAM. The monitor shares the service process and cannot detect a full process crash. Local approval is a demonstration control. Do not expose this server publicly. Hosting needs authenticated controls, an independent monitor and surge state that survives a redeployment.

Run `node --test` for local tests with temporary config copies and real HTTP requests. A GitHub Actions workflow is included for manual runs and pull requests after publishing. Review billing before publishing. No deployment credentials required.

## Render Free demo

Use the included render.yaml or choose Node 24, build with node --check monitor.js && node --test, start with node cloud.mjs and probe /live. Only cloud.mjs is intended for public hosting.

Open the dashboard and trigger a surge. The visible tab polls GET /health?load=peak and POST /api/payments?load=peak every five seconds. Two consecutive 503 responses open an incident. Keep the tab open, review a pull request changing values.yaml to 512Mi, then merge and deploy. Confirm the new revision and two HTTP 200 results under peak load. Revert to 256Mi through Git for the next demo. Returning to normal load only changes this tab.

This is a synthetic exercise. The cloud service accepts no payment details and has no configuration write routes. The monitor pauses when hidden. Render may sleep when idle.
# Staged memory demonstration

The simulator now starts at 128 MiB. Use Stage 1 to model 192 MiB demand and Stage 2 to model 384 MiB. The expected configuration changes are 128 → 256 → 512 MiB. Keep each load active while checking recovery. The cloud dashboard provides both stage buttons. The local simulator advances to the next stage after recovery.

These limits and OOM results are synthetic. No container memory is allocated or changed. Run `node --test` for the local and cloud simulation tests. Publish changes through the existing GitHub Actions and Render deployment workflow before testing the hosted site.

## Payment timeout regression (cloud simulator)

`gateway.json` controls a simulated gateway timeout. The normal value is 500 ms. The simulated gateway responds in 100 ms, without external requests or real waiting.

1. In a separate demo branch, change `timeoutMs` from 500 to 5 and open a PR. Merge and deploy when ready to demonstrate the faulty revision.
2. Check the cloud dashboard. Health remains HTTP 200 while the synthetic payment returns HTTP 504 with `GatewayTimeout` and the deployed revision.
3. Restore `timeoutMs` to 500 in a rollback PR. After review, merge and deploy. Verify both probes return HTTP 200 on the new revision.

The cloud dashboard detects this failure while visible. Configure AuditReady's gateway-timeout endpoint with matching health and transaction URLs to enable scheduled investigation. The memory stages remain available independently. No real payment is processed.

# Shared simulator state

The cloud dashboard controls a single server-side load. Health and payment
requests report that state without query parameters. Set `DEMO_CONTROL_TOKEN`
to a random secret of at least 32 characters in Render before using the stage
buttons. Enter it when prompted. It is held only in the current page's memory.
Never commit the token. Without it, load changes are rejected.

The shared load is in memory. On restart, the demo starts at normal load for
128Mi, Stage 1 (192Mi demand) for 256Mi, or Stage 2 (384Mi demand) for 512Mi.
This preserves the demonstrated working set after a capacity rollout.
This demo assumes one Render instance. Configure AuditReady to use `/health` and
`/api/payments` with no load query. Both monitors can use the same URLs.

