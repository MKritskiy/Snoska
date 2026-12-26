#!/usr/bin/env bash
# GitHub-hosted Linux runner. Exercise release.sh with real Compose and an isolated volume.
set -Eeuo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_OS:-} == Linux && -d $RUNNER_TEMP ]]
export REAL_DOCKER
REAL_DOCKER=$(command -v docker)
root=$(mktemp -d "$RUNNER_TEMP/snoska-XXXXXXXX")
export TEST_PROJECT="snoska-ci-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
export TEST_TRACE="$root/trace"
export SNOSKA_PORT
SNOSKA_PORT=$(python -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
printf 'SNOSKA_SIGNUP=false\n' > "$root/.env"
mkdir "$root/bin"
# The image has not yet been pushed. Replace only the registry operation and the project name.
cat > "$root/bin/docker" <<'STUB'
#!/usr/bin/env bash
set -eu
[[ $1 == compose && $2 == -p && $3 == snoska ]]
shift 3
if [[ " $* " == *' pull api '* ]]; then exit 0; fi
if [[ " $* " == *' up -d '* ]]; then
  echo "$SNOSKA_IMAGE" >> "$TEST_TRACE"
  if [[ "$SNOSKA_IMAGE" == *'@sha256:ccc'* ]]; then exit 1; fi
fi
SNOSKA_IMAGE=snoska-check:latest exec "$REAL_DOCKER" compose -p "$TEST_PROJECT" "$@"
STUB
chmod +x "$root/bin/docker"
export PATH="$root/bin:$PATH"
cleanup() {
  SNOSKA_IMAGE=snoska-check:latest "$REAL_DOCKER" compose -p "$TEST_PROJECT" --env-file "$root/.env" \
    -f docker-compose.prod.yml down --volumes
}
trap cleanup EXIT
for n in a b c; do
  mkdir -p "$root/releases/$n/deploy"
  cp docker-compose.prod.yml "$root/releases/$n/"
  cp deploy/{release.sh,Caddyfile} "$root/releases/$n/deploy/"
  ref="ghcr.io/mkritskiy/snoska-api@sha256:$(printf '%064d' 0 | tr 0 "$n")"
  if [[ $n == c ]]; then
    if bash "$root/releases/$n/deploy/release.sh" "$ref"; then exit 1; fi
    grep -q '@sha256:ccc' "$TEST_TRACE"
    tail -1 "$TEST_TRACE" | grep -q '@sha256:bbb'
    [[ $(readlink -f "$root/current") == "$root/releases/b" ]]
  else
    bash "$root/releases/$n/deploy/release.sh" "$ref"
    [[ $(readlink -f "$root/current") == "$root/releases/$n" ]]
  fi
done
bash "$root/current/deploy/release.sh" --rollback
[[ $(readlink -f "$root/current") == "$root/releases/a" ]]
[[ $(readlink -f "$root/previous") == "$root/releases/b" ]]
curl -fsS "http://127.0.0.1:$SNOSKA_PORT/healthz" | jq -e '.ok and (.signup == false)'
python - "$root/backups" <<'PY'
import sqlite3, sys
from pathlib import Path
snapshots=list(Path(sys.argv[1]).glob('*.sqlite'))
assert len(snapshots)==3
for file in snapshots:
    with sqlite3.connect(file) as db:
        assert db.execute('pragma integrity_check').fetchone()==('ok',)
        assert db.execute('select count(*) from accounts').fetchone()==(0,)
print('Initial install, upgrade, failed rollout, rollback and SQLite snapshots passed')
PY
