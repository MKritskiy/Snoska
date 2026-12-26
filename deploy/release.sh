#!/usr/bin/env bash
# Execute from a directory installed by ship.sh. No checkout or Git token on the server.
set -Eeuo pipefail
umask 077
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
root=$(cd "$here/../.." && pwd -P)
[[ "$here" == "$root/releases/"* && -f "$root/.env" ]] || {
  echo "Install the server .env and run a release under releases/<id>." >&2; exit 2;
}
exec 9>"$root/deploy.lock"
flock -w 300 9
mkdir -p "$root/backups"
old=$(readlink -f "$root/current" 2>/dev/null || true)
[[ -L "$root/current" ]] || old=''
release=$here
if [[ ${1:-} == --rollback ]]; then
  [[ -L "$root/previous" ]] || { echo "No previous release"; exit 2; }
  release=$(readlink -f "$root/previous")
else
  [[ ${1:-} =~ ^[a-z0-9./_-]+@sha256:[a-f0-9]{64}$ ]] || { echo "Expected an image digest"; exit 2; }
  printf '%s\n' "$1" > "$release/image"
fi

compose() {
  local dir=$1
  shift
  [[ "$dir" == "$root/releases/"* && -r "$dir/image" ]] || return 2
  SNOSKA_IMAGE=$(<"$dir/image") docker compose -p snoska --env-file "$root/.env" \
    -f "$dir/docker-compose.prod.yml" "$@"
}
check() {
  compose "$1" up -d --wait --wait-timeout 125 --pull missing || return 1
  compose "$1" exec -T api node -e \
    'fetch("http://127.0.0.1:8787/healthz").then(async r=>{if(!r.ok||!(await r.json()).ok) process.exit(1)})' || return 1
  if compose "$1" config --services | grep -qx gateway; then
    compose "$1" exec -T gateway caddy validate --config /etc/caddy/Caddyfile || return 1
  fi
}
backup() {
  local file="snoska-$(date -u +%Y%m%dT%H%M%SZ)-$$.sqlite"
  compose "$1" exec -T api node -e '
    const {DatabaseSync}=require("node:sqlite");
    const db=new DatabaseSync("/app/store/accounts.sqlite");
    db.exec("PRAGMA busy_timeout=8000");
    db.prepare("VACUUM INTO ?").run("/app/store/"+process.argv[1]);
    db.close()' "$file"
  compose "$1" cp "api:/app/store/$file" "$root/backups/$file"
  test -s "$root/backups/$file"
  chmod 600 "$root/backups/$file"
  compose "$1" exec -T api node -e \
    'require("node:fs").unlinkSync("/app/store/"+process.argv[1])' "$file"
}
link_release() {
  ln -s "$1" "$root/.$2-$$"
  mv -Tf "$root/.$2-$$" "$root/$2"
}

compose "$release" config --quiet
if [[ ${1:-} != --rollback ]]; then compose "$release" pull api; fi
if [[ -n "$old" ]]; then
  if [[ ${1:-} != --rollback ]]; then
    backup "$old"
  elif compose "$old" ps --status running --services | grep -qx api; then
    backup "$old"
  fi
fi
if ! check "$release"; then
  echo "Health check failed. The new release was not promoted." >&2
  if [[ -n "$old" ]]; then
    check "$old" || { echo "Rollback failed. Inspect the API and database." >&2; exit 3; }
    echo "Restored previous application image and Compose configuration."
  fi
  exit 1
fi
if [[ -n "$old" && "$old" != "$release" ]]; then link_release "$old" previous; fi
link_release "$release" current
echo "Active release $(basename "$release")"

