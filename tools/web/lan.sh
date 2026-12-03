#!/usr/bin/env bash
# Serve the game and the swarm tracker on this machine's LAN address (first 192.168.x / 10.x IPv4), in the background.
#   scripts/lan.sh [gamePort=8091] [trackerPort=4790]      logs: out/logs/{serve,tracker}.log   stop: scripts/lan.sh stop
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p out/logs
if [ "${1:-}" = stop ]; then
  for f in out/logs/serve.pid out/logs/tracker.pid; do [ -f "$f" ] && kill "$(cat "$f")" 2>/dev/null || true; rm -f "$f"; done; exit 0
fi
IP="${LAN_IP:-$(ip -4 -o addr show scope global | awk '{print $4}' | cut -d/ -f1 | grep -E '^(192\.168|10)\.' | head -1)}"
[ -n "$IP" ] || { echo "no LAN IPv4 found; set LAN_IP" >&2; exit 1; }
GP="${1:-8091}" TP="${2:-4790}"
SERVE_HOST="$IP" nohup node tools/serve.mjs "$GP" > out/logs/serve.log 2>&1 & echo $! > out/logs/serve.pid
TRACKER_ROOT="$PWD" TRACKER_HOST="$IP" TRACKER_PORT="$TP" nohup node tools/swarm-tracker/dashboard/server.mjs > out/logs/tracker.log 2>&1 & echo $! > out/logs/tracker.pid
sleep 1
echo "game:    http://$IP:$GP/"
echo "tracker: http://$IP:$TP/"
