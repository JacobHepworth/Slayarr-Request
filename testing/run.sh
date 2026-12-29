#!/usr/bin/env bash
# Builds a plugin, starts a fresh household and tests the plugin in it. Leaves it running, to look at in a browser.
#   testing/run.sh ferrofin    http://localhost:18096, users admin, anna and ben, password fixture-password
#   testing/run.sh jellyfin    http://localhost:18097
#   testing/run.sh ferrofin swap    puts a newly built plugin into the running household
#   testing/run.sh down        stops everything and deletes the test data
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1
dc() { docker compose -f testing/compose.yml "$@"; }
if [ "${1:-}" = down ]; then dc down -v --timeout 3; exit; fi
server=${1:-ferrofin}
docker build -q -f "$server/Dockerfile" --output "dist/$server" . >/dev/null
install() {
  if [ "$server" = ferrofin ]; then echo 'mkdir -p /data/plugins && cp /plugin/*.wasm /data/plugins/ && chown -R ferrofin /data'
  else echo 'mkdir -p /config/plugins && cp -r /plugin/SlayarrRequests /config/plugins/'; fi
}
# Only the plugin is new. Everything else stays as it is.
if [ "${2:-}" = swap ]; then
  dc exec -T -u 0 "$server" sh -c "$(install)"
  dc restart --no-deps -t 3 "$server" >/dev/null 2>&1
  port=18096; [ "$server" = ferrofin ] || port=18097
  for _ in $(seq 60); do
    curl -fs -m 5 "http://localhost:$port/System/Info/Public" "http://localhost:$port/web/index.html" >/dev/null && exit
    sleep 1
  done
  echo "The $server server did not come back" >&2; exit 1
fi
dc rm -sfv slayarr tmdb "$server" >/dev/null 2>&1 || true
docker volume rm -f slayarr-requests-test_library "slayarr-requests-test_$server" >/dev/null 2>&1 || true
docker run --rm --network none -u 0 --entrypoint sh -v "$PWD/testing:/t:ro" -v slayarr-requests-test_media:/media/films jellyfin/jellyfin:12.4 /t/media.sh
dc create "$server" >/dev/null 2>&1
dc run --rm --no-deps -T -u 0 --entrypoint sh "$server" -c "$(install)" 2>/dev/null
dc up -d tmdb slayarr "$server" proxy >/dev/null 2>&1
dc exec -T tmdb node /testing/setup.mjs "http://$server:8096"
dc exec -T -e "SERVER=http://$server:8096" tmdb node --test --test-reporter=spec /testing/plugin.test.mjs
