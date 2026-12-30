#!/bin/bash
# Stores this fork's settings in GitHub, then starts the first real release.
# Run it again any time to change a value. Press Return to keep what is already stored.
set -euo pipefail
cd "$(dirname "$0")/.."
repo="$(gh repo view --json nameWithOwner --jq .nameWithOwner)"
echo "Settings go to $repo. Secrets are not shown while you type or paste them."

variable() { # name, question
  local value current
  current="$(gh variable get "$1" -R "$repo" 2>/dev/null || true)"
  read -rp "$2${current:+ [$current]}: " value
  if [ -n "$value" ]; then gh variable set "$1" -R "$repo" --body "$value"; fi
}
secret() { # name, question
  local value
  read -rsp "$2: " value; echo
  if [ -n "$value" ]; then printf '%s' "$value" | gh secret set "$1" -R "$repo"; fi
}
secret_file() { # name, question, optional "base64"
  local path
  read -rp "$2 (drag the file here): " path
  path="${path%"${path##*[![:space:]]}"}"; path="${path//\\ / }"; path="${path#\'}"; path="${path%\'}"
  if [ -z "$path" ]; then return; fi
  if [ "${3:-}" = base64 ]; then base64 -i "$path" | gh secret set "$1" -R "$repo"
  else gh secret set "$1" -R "$repo" < "$path"; fi
}

variable T3CLONE_ZONE "Domain on Cloudflare, such as example.com"
variable CLOUDFLARE_ACCOUNT_ID "Cloudflare account ID"
secret CLOUDFLARE_API_TOKEN "Cloudflare API token"
variable PLANETSCALE_ORGANIZATION "PlanetScale organization"
secret PLANETSCALE_API_TOKEN_ID "PlanetScale service token ID"
secret PLANETSCALE_API_TOKEN "PlanetScale service token"
variable CLERK_PUBLISHABLE_KEY "Clerk publishable key"
secret CLERK_SECRET_KEY "Clerk secret key"
variable CLERK_CLI_OAUTH_CLIENT_ID "Clerk OAuth application client ID"
variable APPLE_TEAM_ID "Apple team ID"
secret APPLE_API_ISSUER "App Store Connect issuer ID"
secret APPLE_API_KEY_ID "App Store Connect key ID"
secret_file APPLE_API_KEY "App Store Connect key, .p8"
secret APNS_KEY_ID "Push notification key ID"
secret_file APNS_PRIVATE_KEY "Push notification key, .p8"
secret_file CSC_LINK "Developer ID certificate, .p12" base64
secret CSC_KEY_PASSWORD "Password of that .p12"

stored="$(gh variable list -R "$repo" --json name --jq '.[].name'; gh secret list -R "$repo" --json name --jq '.[].name')"
missing=""
for name in T3CLONE_ZONE CLOUDFLARE_ACCOUNT_ID CLOUDFLARE_API_TOKEN PLANETSCALE_ORGANIZATION \
  PLANETSCALE_API_TOKEN_ID PLANETSCALE_API_TOKEN CLERK_PUBLISHABLE_KEY CLERK_SECRET_KEY \
  CLERK_CLI_OAUTH_CLIENT_ID APPLE_TEAM_ID APPLE_API_ISSUER APPLE_API_KEY_ID APPLE_API_KEY \
  APNS_KEY_ID APNS_PRIVATE_KEY CSC_LINK CSC_KEY_PASSWORD; do
  grep -qx "$name" <<<"$stored" || missing+=" $name"
done
if [ -n "$missing" ]; then echo "Still missing:$missing"; echo "Not live yet. Run this again when you have them."; exit 1; fi

read -rp "Everything is stored. Go live now? This creates the PlanetScale database, about \$5 a month. [y/N] " answer
if [ "$answer" != y ]; then exit 0; fi
gh variable set T3CLONE_LIVE -R "$repo" --body true
gh workflow run release.yml -R "$repo"
echo "Started. Watch it with: gh run watch -R $repo"
