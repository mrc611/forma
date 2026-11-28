#!/usr/bin/env bash
# Deploy a Forma release archive uploaded by GitHub Actions.
# Usage: REVISION=<sha> bash remote.sh /tmp/forma-release.tar.gz
set -Eeuo pipefail

ARCHIVE=${1:?usage: remote.sh /path/to/release.tar.gz}
REVISION=${REVISION:-manual}
APP=/var/www/fastuser/data/forma
WEB=/var/www/fastuser/data/www/611.su
SERVICE=forma-api
UV=/usr/local/bin/uv
PYTHON=/opt/forma-python/bin/python3.12
OWNER=fastuser

log() { printf '\n== %s ==\n' "$*"; }

[ -f "$ARCHIVE" ] || { echo "release archive not found: $ARCHIVE" >&2; exit 1; }
[ -d "$APP" ] || { echo "app directory not found: $APP" >&2; exit 1; }
[ -d "$WEB" ] || { echo "web root not found: $WEB" >&2; exit 1; }
[ -x "$UV" ] || { echo "uv not found: $UV" >&2; exit 1; }
[ -x "$PYTHON" ] || { echo "python not found: $PYTHON" >&2; exit 1; }

STAGE=$(mktemp -d /var/tmp/forma-release.XXXXXX)
trap 'rm -rf "$STAGE"' EXIT
tar -xzf "$ARCHIVE" -C "$STAGE"
rm -f "$ARCHIVE"

test -f "$STAGE/frontend/dist/index.html"
test -d "$STAGE/frontend/dist/assets"
test -d "$STAGE/hd_api"
test -d "$STAGE/hd_core"
test -f "$STAGE/pyproject.toml"
test -f "$STAGE/uv.lock"

BACKUP="$STAGE/backup"
mkdir -p "$BACKUP"
cp -a "$APP/hd_api" "$BACKUP/hd_api"
cp -a "$APP/hd_core" "$BACKUP/hd_core"
cp -a "$APP/pyproject.toml" "$BACKUP/pyproject.toml"
cp -a "$APP/uv.lock" "$BACKUP/uv.lock"
cp -a "$WEB/index.html" "$BACKUP/index.html"

SWAPPED=0
rollback() {
  trap - ERR
  set +e
  log "Deployment failed, rolling back"
  rm -rf "$APP/hd_api" "$APP/hd_core"
  cp -a "$BACKUP/hd_api" "$APP/hd_api"
  cp -a "$BACKUP/hd_core" "$APP/hd_core"
  cp -a "$BACKUP/pyproject.toml" "$APP/pyproject.toml"
  cp -a "$BACKUP/uv.lock" "$APP/uv.lock"
  cp -a "$BACKUP/index.html" "$WEB/index.html"
  chown -R "$OWNER:$OWNER" "$APP/hd_api" "$APP/hd_core" \
    "$APP/pyproject.toml" "$APP/uv.lock" "$WEB/index.html"
  systemctl restart "$SERVICE"
  sleep 2
  curl -fsS --max-time 3 http://127.0.0.1:8001/healthz || true
  exit 1
}
trap 'if [ "$SWAPPED" -eq 1 ]; then rollback; fi' ERR

log "Installing release $REVISION"
install -m 644 -o "$OWNER" -g "$OWNER" "$STAGE/pyproject.toml" "$APP/pyproject.toml"
install -m 644 -o "$OWNER" -g "$OWNER" "$STAGE/uv.lock" "$APP/uv.lock"

if ! (cd "$APP" && runuser -u "$OWNER" -- env HOME=/var/www/fastuser UV_CACHE_DIR="$APP/.uv-cache" "$UV" sync --frozen --no-dev --no-progress --python "$PYTHON" --extra api --extra astronomy); then
  log "Dependency sync failed; restoring manifests"
  cp -a "$BACKUP/pyproject.toml" "$APP/pyproject.toml"
  cp -a "$BACKUP/uv.lock" "$APP/uv.lock"
  chown "$OWNER:$OWNER" "$APP/pyproject.toml" "$APP/uv.lock"
  exit 1
fi

SWAPPED=1
log "Swapping backend code"
for name in hd_api hd_core; do
  rm -rf "$APP/$name"
  cp -a "$STAGE/$name" "$APP/$name"
  chown -R "$OWNER:$OWNER" "$APP/$name"
done

log "Publishing frontend"
install -d -o "$OWNER" -g "$OWNER" -m 755 "$WEB/assets"
cp -a "$STAGE/frontend/dist/assets/." "$WEB/assets/"
chown -R "$OWNER:$OWNER" "$WEB/assets"
install -m 644 -o "$OWNER" -g "$OWNER" "$STAGE/frontend/dist/index.html" "$WEB/.index.html.next"
mv -f "$WEB/.index.html.next" "$WEB/index.html"
find "$WEB/assets" -type f -mtime +30 -delete

install -d -o root -g root -m 755 "$APP/deploy"
install -m 755 "$STAGE/scripts/deploy/remote.sh" "$APP/deploy/remote.sh"

log "Restarting $SERVICE"
systemctl restart "$SERVICE"

healthy=0
for _ in $(seq 1 30); do
  if curl -fsS --max-time 2 http://127.0.0.1:8001/healthz >/dev/null 2>&1; then
    healthy=1
    break
  fi
  sleep 1
done

if [ "$healthy" -ne 1 ]; then
  log "Health check failed"
  systemctl status "$SERVICE" --no-pager -l || true
  journalctl -u "$SERVICE" -n 60 --no-pager || true
  rollback
fi

printf '%s\n' "$REVISION" > "$APP/REVISION"
chown "$OWNER:$OWNER" "$APP/REVISION"
trap - ERR

log "Deployed $REVISION"
curl -fsS --max-time 3 http://127.0.0.1:8001/healthz
printf '\n'
grep -o 'assets/index-[^" ]*' "$WEB/index.html" | head -2