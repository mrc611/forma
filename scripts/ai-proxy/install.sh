#!/usr/bin/env bash
# Set up an AI-only VLESS proxy on the VDS.
# Usage: FORMA_VLESS_URL='vless://...' OPENROUTER_API_KEY='...' bash scripts/ai-proxy/install.sh
set -Eeuo pipefail

: "${FORMA_VLESS_URL:?set FORMA_VLESS_URL}"
: "${OPENROUTER_API_KEY:?set OPENROUTER_API_KEY}"

ENV_FILE=${FORMA_ENV_FILE:-/etc/forma/forma.env}
PROXY_URL=http://127.0.0.1:1080

if ! command -v xray >/dev/null 2>&1; then
  bash -c "$(curl -fsSL https://github.com/XTLS/Xray-install/raw/main/install-release.sh)" @ install
fi

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
python3 "$ROOT/scripts/ai-proxy/render_xray_config.py"

systemctl enable xray
systemctl restart xray
systemctl is-active --quiet xray

touch "$ENV_FILE"
chmod 600 "$ENV_FILE"
for pair in "OPENROUTER_API_KEY=$OPENROUTER_API_KEY" "FORMA_AI_PROXY=$PROXY_URL" "FORMA_AI_CACHE_DIR=/var/tmp/forma-ai-cache"; do
  key=${pair%%=*}
  if grep -q "^${key}=" "$ENV_FILE"; then
    sed -i "s|^${key}=.*|${pair}|" "$ENV_FILE"
  else
    printf '%s\n' "$pair" >> "$ENV_FILE"
  fi
done

systemctl restart forma-api
systemctl is-active --quiet forma-api
echo 'AI proxy configured for LLM provider hosts only'
