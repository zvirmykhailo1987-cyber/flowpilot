#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Mykhailo Zvir
#
# Deploy (or redeploy) the flowpilot dashboard demo to the VPS. Same pattern as the other showcase demos.
#   bash deploy/deploy_flowpilot.sh
# Builds ONLY from `git archive HEAD` (never working-tree extras). Creates/updates only: image flowpilot:<sha>,
# container flowpilot-web. Static files, read-only container, no secrets, noindex.
set -euo pipefail
IP=${FLOWPILOT_VPS_IP:?set FLOWPILOT_VPS_IP}
KEY=${FLOWPILOT_VPS_KEY:-$HOME/.ssh/id_ed25519_netcup}
REPO=$(cd "$(dirname "$0")/.." && pwd)
HOST=flowpilot-demo.$IP.sslip.io
rssh() { ssh -i "$KEY" -o BatchMode=yes root@$IP "$@"; }
SHA=$(git -C "$REPO" rev-parse --short=12 HEAD)
TAR=$(mktemp -u /tmp/flowpilot-XXXX).tar
git -C "$REPO" archive --format=tar HEAD -o "$TAR"
scp -q -i "$KEY" -o BatchMode=yes "$TAR" root@$IP:/tmp/flowpilot-$SHA.tar
rm -f "$TAR"
echo "built from $REPO @ $SHA → https://$HOST"

rssh SHA=$SHA HOST=$HOST bash -s <<'REMOTE'
set -euo pipefail
B=/opt/demo-build/flowpilot
rm -rf "$B" && mkdir -p "$B" && tar -xf /tmp/flowpilot-$SHA.tar -C "$B" && rm -f /tmp/flowpilot-$SHA.tar
docker build -q -f "$B/deploy/Dockerfile" -t flowpilot:$SHA "$B" >/dev/null
docker tag flowpilot:$SHA flowpilot:current
rm -rf "$B"
docker rm -f flowpilot-web >/dev/null 2>&1 || true
docker run -d --name flowpilot-web --restart unless-stopped --network coolify \
  --read-only --tmpfs /tmp:rw,noexec,nosuid,size=16m \
  --memory 128m --memory-swap 128m --cpus 0.5 --pids-limit 64 \
  --security-opt no-new-privileges:true --cap-drop ALL \
  --log-opt max-size=10m --log-opt max-file=3 \
  -l traefik.enable=true -l traefik.docker.network=coolify \
  -l "traefik.http.routers.flowpilot-http.entrypoints=http" \
  -l "traefik.http.routers.flowpilot-http.rule=Host(\`$HOST\`)" \
  -l "traefik.http.routers.flowpilot-http.middlewares=flowpilot-redirect" \
  -l "traefik.http.middlewares.flowpilot-redirect.redirectscheme.scheme=https" \
  -l "traefik.http.middlewares.flowpilot-redirect.redirectscheme.permanent=true" \
  -l "traefik.http.routers.flowpilot.entrypoints=https" \
  -l "traefik.http.routers.flowpilot.rule=Host(\`$HOST\`)" \
  -l "traefik.http.routers.flowpilot.tls=true" \
  -l "traefik.http.routers.flowpilot.tls.certresolver=letsencrypt" \
  -l "traefik.http.services.flowpilot.loadbalancer.server.port=8080" \
  flowpilot:current >/dev/null
docker images flowpilot --format '{{.Tag}}' | grep -v -x -e current -e "$SHA" | xargs -r -I{} docker rmi "flowpilot:{}" >/dev/null 2>&1 || true
echo "deployed flowpilot:$SHA"
REMOTE
