#!/bin/sh
# FlowOps n8n bootstrap.
# 1. Creates/updates the three credentials from environment variables (no secrets in the repo).
# 2. Imports the workflow JSON files from /flowops/workflows (upsert by fixed workflow id).
# 3. Publishes (activates) them, then starts n8n.
# Set FLOWOPS_N8N_AUTO_IMPORT=false to keep workflows you edited in the n8n editor.
set -eu

# n8n 3.x seeds its database encryption keys only in `n8n start`, and CLI imports need them.
# On the very first boot, start n8n once and wait until it is FULLY initialised (migrations and
# key bootstrap finished: "Editor is now accessible"), then stop it. /healthz is not enough:
# it answers while migrations are still running.
MARKER=/home/node/.n8n/.flowops-initialised
INIT_LOG=/tmp/flowops-n8n-init.log
if [ ! -f "$MARKER" ]; then
  echo "[flowops] first boot: initialising the n8n database and encryption keys"
  n8n start > "$INIT_LOG" 2>&1 &
  PID=$!
  i=0
  until grep -q "Editor is now accessible" "$INIT_LOG" 2>/dev/null; do
    i=$((i + 1))
    if ! kill -0 "$PID" 2>/dev/null; then
      cat "$INIT_LOG"
      echo "[flowops] n8n exited during initialisation"
      exit 1
    fi
    if [ "$i" -gt 180 ]; then
      cat "$INIT_LOG"
      echo "[flowops] n8n did not become healthy during initialisation"
      kill "$PID" 2>/dev/null || true
      exit 1
    fi
    sleep 2
  done
  kill -TERM "$PID"
  wait "$PID" || true
  touch "$MARKER"
  echo "[flowops] initialisation complete"
fi

if [ "${FLOWOPS_N8N_AUTO_IMPORT:-true}" = "true" ]; then
  echo "[flowops] provisioning credentials"
  node /flowops/provision-credentials.mjs > /tmp/flowops-credentials.json
  if ! n8n import:credentials --input=/tmp/flowops-credentials.json; then
    rm -f /tmp/flowops-credentials.json "$MARKER"
    echo "[flowops] credential import failed; n8n will re-initialise on the next restart"
    exit 1
  fi
  rm -f /tmp/flowops-credentials.json

  echo "[flowops] importing workflows"
  n8n import:workflow --separate --input=/flowops/workflows

  for id in flowopsIntake001 flowopsStatus001 flowopsSummary01; do
    echo "[flowops] publishing workflow ${id}"
    n8n publish:workflow --id="${id}" || echo "[flowops] WARNING: could not publish ${id}; open the n8n editor and publish it manually."
  done
else
  echo "[flowops] FLOWOPS_N8N_AUTO_IMPORT=false: skipping credential/workflow import"
fi

exec n8n start
