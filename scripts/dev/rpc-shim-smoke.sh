#!/usr/bin/env bash
# DEV ONLY: curl smoke test for scripts/dev/rpc-shim.mjs (expects a LOCAL database with the orbit2 migration).
#   node scripts/dev/rpc-shim.mjs --db orbit_shim_test --port 54400 &
#   scripts/dev/rpc-shim-smoke.sh http://127.0.0.1:54400
# The auth values below are fixed test strings, not real keys.
set -euo pipefail
base="${1:-http://127.0.0.1:54400}"
rpc() { # rpc <fn> <json> → prints "<status> <body>"
  curl -s -o /tmp/rpc-shim-smoke.$$ -w '%{http_code}' -X POST "$base/rest/v1/rpc/$1" \
    -H 'apikey: dummy' -H 'Authorization: Bearer dummy' -H 'Content-Type: application/json' --data-binary "$2"
  printf ' %s\n' "$(cat /tmp/rpc-shim-smoke.$$)"
  rm -f /tmp/rpc-shim-smoke.$$
}
expect() { # expect <label> <wanted-regex> <actual>
  if [[ "$3" =~ $2 ]]; then echo "ok   $1: $3"; else echo "FAIL $1: $3 (wanted /$2/)"; exit 1; fi
}

auth="smoke$(date +%s%N | sha256sum | head -c 38)"           # 43 chars of [a-z0-9]
auth="${auth:0:43}"
out=$(rpc orbit2_create_space "{\"p_auth\":\"$auth\"}");         expect create_space '^200 \{"space":"[0-9a-f-]{36}"\}$' "$out"
space=$(sed -E 's/.*"space":"([0-9a-f-]+)".*/\1/' <<<"$out")
out=$(rpc orbit2_check "{\"p_space\":\"$space\",\"p_auth\":\"$auth\"}");   expect check '^200 .*"docs":0' "$out"
k="abcdefghijklmnopqrstuvwxyz012345"
out=$(rpc orbit2_push "{\"p_space\":\"$space\",\"p_auth\":\"$auth\",\"p_docs\":[{\"k\":\"$k\",\"updated_at\":\"2026-01-01T00:00:00.000Z\",\"blob\":\"1.AAAA\"},{\"k\":\"x\"}]}")
expect push '^200 .*\["ok","invalid"\]' "$out"
out=$(rpc orbit2_pull "{\"p_space\":\"$space\",\"p_auth\":\"$auth\",\"p_since\":0,\"p_limit\":500}")
expect pull "^200 .*\"k\":\"$k\".*\"more\":false" "$out"
out=$(rpc orbit2_pull "{\"p_space\":\"$space\",\"p_auth\":\"$auth\",\"p_since\":0}");  expect pull-default-limit '^200 ' "$out"
out=$(rpc orbit2_check "{\"p_space\":\"$space\",\"p_auth\":\"${auth:0:42}A\"}"); expect wrong-auth '^403 \{"code":"28000"' "$out"
out=$(rpc orbit2_push "{\"p_space\":\"$space\",\"p_auth\":\"$auth\",\"p_docs\":{}}");  expect bad-docs '^400 \{"code":"22023"' "$out"
out=$(rpc orbit2_pair_peek '{"p_lookup":"ABI"}');                expect peek-malformed '^400 \{"code":"22023"' "$out"
out=$(rpc orbit2_pair_peek '{"p_lookup":"ZZZ"}');                expect peek-gone '^200 \{"state":"gone"\}' "$out"
out=$(rpc orbit2_make_code "{\"p_space\":\"$space\",\"p_secret\":\"$auth\"}"); expect old-fn '^404 \{"code":"PGRST202"' "$out"
out=$(rpc orbit2_check "{\"p_space\":\"$space\",\"p_secret\":\"$auth\"}");     expect old-arg-names '^404 \{"code":"PGRST202"' "$out"
out=$(rpc orbit2_check "{\"p_space\":\"not-a-uuid\",\"p_auth\":\"$auth\"}");   expect bad-uuid '^400 \{"code":"22P02"' "$out"
out=$(rpc orbit2_check 'not json');                                expect bad-json '^400 \{"code":"PGRST102"' "$out"
out=$(rpc orbit2_delete_space "{\"p_space\":\"$space\",\"p_auth\":\"$auth\"}"); expect delete '^200 \{"ok":true\}' "$out"
out=$(curl -s -o /dev/null -w '%{http_code}' -X OPTIONS "$base/rest/v1/rpc/orbit2_check" \
  -H 'Origin: http://localhost:3000' -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: apikey, content-type')
expect cors-preflight '^204$' "$out"
hdr=$(curl -s -D - -o /dev/null -X OPTIONS "$base/rest/v1/rpc/orbit2_check" -H 'Access-Control-Request-Headers: apikey, content-type' | tr -d '\r')
expect cors-headers 'access-control-allow-origin: \*' "$(tr 'A-Z' 'a-z' <<<"$hdr")"
echo "rpc-shim smoke test passed"
