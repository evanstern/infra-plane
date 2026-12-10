#!/usr/bin/env bash
# Validate deploy/compose.yaml in three configurations (spec 008, SC-002) and assert that
# slice-2 values reach the app service while no stub secret value reaches the rendered config.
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

base_env() {
  cat <<ENV
IP_IMAGE=example.internal/infra-plane:main
IP_PUBLIC_URL=https://plane.example.internal
IP_OIDC_ISSUER=https://idp.example.internal
IP_OIDC_CLIENT_ID=infra-plane
IP_PVE_URL=https://pve.example.internal:8006
IP_PVE_TOKEN_ID=user@pve!stub
IP_SECRETS_DIR=$secrets
ENV
}

render() { # render <name> <env file>; prints the rendered config
  docker compose -f "$compose" --env-file "$2" config 2>"$tmp/$1.err" ||
    { cat "$tmp/$1.err" >&2; fail "configuration '$1' does not validate"; }
}

# 1. Slice 1 only: no optional secret files, IP_HYPERVISOR unset.
base_env >"$tmp/c1.env"
out1="$(render slice1 "$tmp/c1.env")"
grep -q 'IP_HYPERVISOR: proxmox' <<<"$out1" || fail "IP_HYPERVISOR does not default to proxmox"

# 2. A gateway without a key, fake hypervisor.
{ base_env; cat <<ENV
IP_HYPERVISOR=fake
IP_LLM_KIND=openai
IP_LLM_URL=https://gateway.example.internal/v1
IP_LLM_MODEL=stub-model
ENV
} >"$tmp/c2.env"
out2="$(render gateway-no-key "$tmp/c2.env")"
grep -q 'IP_HYPERVISOR: fake' <<<"$out2" || fail "IP_HYPERVISOR from .env does not reach the app"

# 3. Every feature, with both optional secret files present.
echo "stub-secret-llm-key-value" >"$secrets/llm_api_key"
echo "stub-secret-akashic-token-value" >"$secrets/akashic_token"
{ base_env; cat <<ENV
IP_HYPERVISOR=proxmox
IP_LLM_KIND=openai
IP_LLM_URL=https://gateway.example.internal/v1
IP_LLM_MODEL=stub-model
IP_LLM_JUDGE_MODEL=stub-judge
IP_AKASHIC_URL=https://akashic.example.internal
IP_SOURCE_DEADLINE_MS=5000
IP_QA_MAX_TURNS=7
IP_LLM_API_KEY_FILE=/run/infra-plane/secrets/llm_api_key
IP_AKASHIC_TOKEN_FILE=/run/infra-plane/secrets/akashic_token
ENV
} >"$tmp/c3.env"
out3="$(render all-features "$tmp/c3.env")"

for want in \
  'IP_LLM_KIND: openai' \
  'IP_LLM_URL: https://gateway.example.internal/v1' \
  'IP_LLM_MODEL: stub-model' \
  'IP_LLM_JUDGE_MODEL: stub-judge' \
  'IP_AKASHIC_URL: https://akashic.example.internal' \
  'IP_SOURCE_DEADLINE_MS: "5000"' \
  'IP_QA_MAX_TURNS: "7"' \
  'IP_LLM_API_KEY_FILE: /run/infra-plane/secrets/llm_api_key' \
  'IP_AKASHIC_TOKEN_FILE: /run/infra-plane/secrets/akashic_token'; do
  grep -qF "$want" <<<"$out3" || fail "app environment lacks: $want"
done

# No stub secret value may appear in any rendered config.
for out in "$out1" "$out2" "$out3"; do
  if grep -q 'stub-secret-' <<<"$out"; then
    fail "a stub secret value appears in rendered config"
  fi
done

echo "check-compose: ok (3 configurations)"
