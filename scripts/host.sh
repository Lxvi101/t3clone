#!/bin/bash
# Points the official t3 CLI on a Linux machine at this fork's relay. The settings sit next
# to t3's service file, so t3 updates keep them.
# Usage: host.sh <domain> <Clerk publishable key> <Clerk OAuth client ID> <your email>
set -euo pipefail
[ $# -eq 4 ] || { sed -n 4p "$0"; exit 1; }
settings=(
  "T3CODE_RELAY_URL=https://relay.$1"
  "T3CODE_HOSTED_APP_URL=https://app.$1"
  "T3CODE_CLERK_PUBLISHABLE_KEY=$2"
  "T3CODE_CLERK_CLI_OAUTH_CLIENT_ID=$3"
)
dir="$HOME/.config/systemd/user/t3code.service.d"
mkdir -p "$dir"
{ echo "[Service]"; printf 'Environment=%s\n' "${settings[@]}"; } > "$dir/t3clone.conf"
systemctl --user daemon-reload
env "${settings[@]}" t3 connect --for "$4"
echo "Approve this machine in the t3clone Mac app if the code matches. If t3 was already"
echo "running, restart it with: t3 service restart (this stops running agents)."
