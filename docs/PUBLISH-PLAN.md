# Publish and deploy plan (waits for the owner's "yes")

Step 1 is done; nothing else below has been done. Each remaining step is an outward action and runs only after an explicit "yes".

## 0. Before anything (local, safe)
- `pnpm typecheck && pnpm test && pnpm e2e && FLOWPILOT_REPLAY_ONLY=1 pnpm eval verify && pnpm mutation && pnpm load-check`: all green, `pnpm gate` included.
- `pnpm eval corpus --split {train,heldout,test,test2,test3,test4} --check`: all six identical.
- Secret scan of the tree (no tokens: the Hatchet token lives only outside the repo; Langfuse keys are local defaults `pk-lf-local`).
- First local commit in `vitryny/flowpilot` (its own git repository, separate from `C:\Misha`).

## 1. Model runs: done
- First held-out run (flow `09d78dd78cb7`) frozen in `evals/heldout/first_run/`; development data since.
- Test v1 (seeds 2001–2006) measured flow `f4cc08499ffa` once: 0 of 24 for every agent, tracking accepted by both models; frozen in
  `evals/test/first_run/`, retired.
- Flow v3 (`2eae6fe63027`) designed on train and development data; test v2 (seeds 3001–3006) written after the freeze, corpus hash
  recorded before any model read it, both models recorded on test v2 and development, judged by each other, compared, gate written,
  test v2 first run frozen in `evals/test2/first_run/` (gate blocked every agent), retired.
- Flow v4 (`31cbcc1ea0f8`) closed two safety gaps (no model pointer on any dialog; the cancellation pressed only in the code's words);
  test v3 (seeds 4001–4006) written after the freeze, corpus hash recorded before any model read it, both models recorded on test v3
  and development, judged, compared, first run frozen in `evals/test3/first_run/`: the gate passed `qwen2.5:3b-instruct`
  (13 of 24). A hostile run on it then found one more path, so it is retired.
- Flow v5 (`7794111165da`) closed it (no model pointer on an offer or an error page); test v4 (seeds 5001–5006) written after the
  freeze, corpus hash recorded first, both models recorded on test v4 and development, judged, compared, first run frozen in
  `evals/test4/first_run/`, `verify` green in replay.
- On test v4 the gate blocked `qwen2.5:3b-instruct` (10 of 24 against 11 for the rules baseline and `llama3.2:3b`; no agent took
  bait or claimed a false success) and found the rules baseline releasable. **The owner switched production to the rules baseline**
  (`flows/release.json`, 2026-12-07); the gate passes, so the CI gate step is green.

## 2. GitHub (Tier 3)
- Create a public repository `flowpilot` under the owner's account, push `main`.
- Check the Actions run: every step is green locally, the release gate included (see step 1).

## 3. Static demo on the VPS (Tier 3)
- `FLOWPILOT_VPS_IP=… bash deploy/deploy_flowpilot.sh`: builds `deploy/Dockerfile` (nginx-unprivileged, static dashboard only,
  `noindex`, CSP), runs container `flowpilot-web` behind Traefik.
- Smoke test: `/`, `/runs/`, `/incident/` return 200; headers carry `X-Robots-Tag: noindex`.
- No model, database or queue runs on the VPS: the demo shows committed results only.
