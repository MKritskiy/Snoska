#!/usr/bin/env bash
# Only the deployment bundle and immutable image reference travel over SSH.
set -Eeuo pipefail
umask 077
: "${DEPLOY_SSH_KEY:?Missing private key}" "${DEPLOY_KNOWN_HOSTS:?Missing pinned host key}"
: "${DEPLOY_USER:?Missing user}" "${DEPLOY_HOST:?Missing host}" "${IMAGE_REF:?Missing image}"
port=${DEPLOY_PORT:-22}
[[ $port =~ ^[1-9][0-9]{0,4}$ && $port -le 65535 ]]
[[ "$DEPLOY_USER" =~ ^[a-z_][a-z0-9_-]*$ && "$DEPLOY_HOST" =~ ^[a-zA-Z0-9][a-zA-Z0-9.-]*$ ]]
[[ "$IMAGE_REF" =~ ^[a-z0-9./_-]+@sha256:[a-f0-9]{64}$ ]]
id="${GITHUB_SHA:0:12}-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
[[ "$id" =~ ^[a-f0-9]{12}-[0-9]+-[0-9]+$ ]]
dir="/opt/snoska/releases/$id"
conf=$(mktemp -d)
trap 'rm -f -- "$conf/key" "$conf/hosts"; rmdir -- "$conf"' EXIT
printf '%s\n' "$DEPLOY_SSH_KEY" | tr -d '\r' > "$conf/key"
printf '%s\n' "$DEPLOY_KNOWN_HOSTS" | tr -d '\r' > "$conf/hosts"
unset DEPLOY_SSH_KEY DEPLOY_KNOWN_HOSTS
tar -cf - docker-compose.prod.yml deploy/Caddyfile deploy/release.sh |
  ssh -T -p "$port" -l "$DEPLOY_USER" -i "$conf/key" -o BatchMode=yes -o IdentitiesOnly=yes \
    -o ConnectTimeout=20 -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$conf/hosts" \
    "$DEPLOY_HOST" "set -eu; umask 077; test -r /opt/snoska/.env; mkdir -p '$dir'; cd '$dir'; tar -xf -; bash deploy/release.sh '$IMAGE_REF'"

