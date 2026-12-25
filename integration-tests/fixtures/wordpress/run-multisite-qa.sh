#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
# A dedicated, unguessable project per invocation; never reuse an old fixture.
run_id="$(python3 -c 'import uuid; print(uuid.uuid4().hex)')"
[[ "$run_id" =~ ^[0-9a-f]{32}$ ]]
export WP_COMPOSE_PROJECT="convor-wp-ms-qa-$run_id"
readonly WP_COMPOSE_PROJECT
export WP_PORT=0
export WP_IMAGE="${WP_MULTISITE_IMAGE:-wordpress:php8.3-apache}"
compose=(docker compose --project-name "$WP_COMPOSE_PROJECT" -f integration-tests/fixtures/wordpress/docker-compose.yml)
# Nothing created by this invocation yet: build failures must never trigger teardown.
python3 scripts/build-wordpress.py
label="label=com.docker.compose.project=$WP_COMPOSE_PROJECT"
for type in container network volume; do
  case "$type" in
    container) existing="$(docker container ls -aq --filter "$label")" ;;
    network) existing="$(docker network ls -q --filter "$label")" ;;
    volume) existing="$(docker volume ls -q --filter "$label")" ;;
  esac
  [[ -z "$existing" ]] || { echo "QA project already exists; refusing to reuse or remove it" >&2; exit 1; }
done
cleanup() {
  local result=$?
  trap - EXIT INT TERM HUP
  if ! "${compose[@]}" down --volumes; then
    echo "Cleanup incomplete for $WP_COMPOSE_PROJECT" >&2
    if [[ "$result" == 0 ]]; then result=1; fi
  fi
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP
"${compose[@]}" up -d --wait db wp
port="$("${compose[@]}" port wp 80 | awk -F: '$1=="127.0.0.1" {print $2}')"
[[ "$port" =~ ^[0-9]+$ ]]
"${compose[@]}" --profile tools run --rm --entrypoint sh -e QA_WP_URL="http://127.0.0.1:$port" cli /fixture-repo/integration-tests/fixtures/wordpress/multisite-lifecycle.sh
