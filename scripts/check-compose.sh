#!/usr/bin/env bash
# Validate deploy/compose.yaml in three configurations and assert the manifest contract (spec 125 D6,
# ADR-0115; originally spec 008, SC-002): compose passes IP_REALM_FILE, the manifest mount, and secret
# file paths only. Non-secret IP_* settings belong to the realm manifest, so compose must never pass
# them to the app. No stub secret value reaches any rendered config.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
compose="$root/deploy/compose.yaml"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

fail() { echo "check-compose: FAIL: $*" >&2; exit 1; }

secrets="$tmp/secrets"
mkdir -p "$secrets"
for f in db_password database_url session_secret oidc_client_secret pve_token_secret; do
  echo "stub-secret-$f-value" >"$secrets/$f"
done

realm="$tmp/realm.yaml"
echo "# stub realm manifest for check-compose" >"$realm"

base_env() {
  cat <<ENV
IP_IMAGE=example.internal/infra-plane:main
IP_SECRETS_DIR=$secrets
IP_REALM_PATH=$realm
ENV
}

render() { # render <name> <env file>; prints the rendered config
  docker compose -f "$compose" --env-file "$2" config 2>"$tmp/$1.err" ||
    { cat "$tmp/$1.err" >&2; fail "configuration '$1' does not validate"; }
}

# The app service's rendered environment and volumes, from the rendered config text.
app_block() { sed -n '/^  app:/,/^  [^ ]/p' <<<"$1"; }

# 1. Minimal .env: image, secrets dir, realm manifest path. No optional secret files.
base_env >"$tmp/c1.env"
out1="$(render minimal "$tmp/c1.env")"
app1="$(app_block "$out1")"
grep -qF 'IP_REALM_FILE: /config/realm.yaml' <<<"$app1" || fail "app environment lacks IP_REALM_FILE"
for want in \
  'IP_DATABASE_URL_FILE: /run/secrets/database_url' \
  'IP_SESSION_SECRET_FILE: /run/secrets/session_secret' \
  'IP_OIDC_CLIENT_SECRET_FILE: /run/secrets/oidc_client_secret' \
  'IP_PVE_TOKEN_SECRET_FILE: /run/secrets/pve_token_secret'; do
  grep -qF "$want" <<<"$app1" || fail "app environment lacks: $want"
done
# The manifest is mounted read-only at /config/realm.yaml (rendered long syntax: target, then read_only).
grep -qF 'target: /config/realm.yaml' <<<"$app1" || fail "manifest is not mounted at /config/realm.yaml"
grep -A3 'target: /config/realm.yaml' <<<"$app1" | grep -qF 'read_only: true' ||
  fail "manifest mount at /config/realm.yaml is not read-only"

# 2. Optional secret file variables set, with the files present.
echo "stub-secret-llm-key-value" >"$secrets/llm_api_key"
echo "stub-secret-akashic-token-value" >"$secrets/akashic_token"
echo "stub-secret-github-token-value" >"$secrets/github_token"
{ base_env; cat <<ENV
IP_LLM_API_KEY_FILE=/run/infra-plane/secrets/llm_api_key
IP_AKASHIC_TOKEN_FILE=/run/infra-plane/secrets/akashic_token
IP_GITHUB_TOKEN_FILE=/run/infra-plane/secrets/github_token
ENV
} >"$tmp/c2.env"
out2="$(render optional-secrets "$tmp/c2.env")"
app2="$(app_block "$out2")"
for want in \
  'IP_LLM_API_KEY_FILE: /run/infra-plane/secrets/llm_api_key' \
  'IP_AKASHIC_TOKEN_FILE: /run/infra-plane/secrets/akashic_token' \
  'IP_GITHUB_TOKEN_FILE: /run/infra-plane/secrets/github_token'; do
  grep -qF "$want" <<<"$app2" || fail "app environment lacks: $want"
done

# 3. Non-secret IP_* settings in .env must NOT reach the app: the manifest owns them.
{ base_env; cat <<ENV
IP_HYPERVISOR=fake
IP_LLM_KIND=openai
IP_LLM_URL=https://gateway.example.internal/v1
IP_LLM_MODEL=stub-model
IP_PUBLIC_URL=https://plane.example.internal
ENV
} >"$tmp/c3.env"
out3="$(render non-secret-leak "$tmp/c3.env")"
app3="$(app_block "$out3")"
for banned in IP_HYPERVISOR IP_LLM_KIND IP_LLM_URL IP_LLM_MODEL IP_PUBLIC_URL; do
  if grep -q "$banned:" <<<"$app3"; then
    fail "compose passes non-secret $banned to the app (it belongs in the manifest)"
  fi
done

# 4. No stub secret value may appear in any rendered config.
for out in "$out1" "$out2" "$out3"; do
  if grep -q 'stub-secret-' <<<"$out"; then
    fail "a stub secret value appears in rendered config"
  fi
done

echo "check-compose: ok (3 configurations)"
