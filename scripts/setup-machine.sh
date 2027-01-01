#!/bin/sh
# Adds a Linux machine to t3clone. The workflow fills in the @VALUES@ and publishes this:
#   curl -fsSL https://app.<domain>/setup.sh | sh -s <your email>
# It installs the official t3, or updates it, so `t3 update` keeps working. The settings go
# into t3's own service.env, which updates leave alone.
set -eu

email="${1:-}"
case "$email" in
  *@*.*) ;;
  *) echo "Usage: curl -fsSL @APP_URL@/setup.sh | sh -s <your email>" >&2; exit 1 ;;
esac
[ "$(uname -s)" = Linux ] || { echo "This is for Linux. On a Mac or Windows PC, install the t3clone app." >&2; exit 1; }

running=false
if systemctl --user is-active --quiet t3code.service 2>/dev/null; then
  running=true
  (: < /dev/tty) 2>/dev/null || { echo "T3 Code is running here. Run this in a terminal to confirm the restart." >&2; exit 1; }
  printf 'T3 Code has to restart, which stops agents running on this machine. Continue? [y/N] '
  read -r answer < /dev/tty
  case "$answer" in y | Y | yes) ;; *) echo "Nothing changed."; exit 1 ;; esac
fi

curl -fsSL https://t3.codes/install.sh | sh
t3="${T3CODE_INSTALL_BIN_DIR:-$HOME/.local/bin}/t3"

export T3CODE_RELAY_URL="@RELAY_URL@"
export T3CODE_HOSTED_APP_URL="@APP_URL@"
export T3CODE_CLERK_PUBLISHABLE_KEY="@CLERK_KEY@"
export T3CODE_CLERK_CLI_OAUTH_CLIENT_ID="@CLERK_CLIENT@"
keys='T3CODE_(RELAY_URL|HOSTED_APP_URL|CLERK_PUBLISHABLE_KEY|CLERK_CLI_OAUTH_CLIENT_ID)'
file="${T3CODE_HOME:-$HOME/.t3}/service.env"
touch "$file"
switched=true
if grep -qxF "T3CODE_RELAY_URL=$T3CODE_RELAY_URL" "$file"; then switched=false; fi
kept="$(grep -Ev "^$keys=" "$file" || true)"
{
  [ -z "$kept" ] || printf '%s\n' "$kept"
  env | grep -E "^$keys="
} > "$file"

result="$("$t3" connect --for "$email")"
printf '%s\n' "$result"
if "$running"; then "$t3" service restart; fi
case "$switched $result" in
  "true "*"already linked"*)
    echo "It is still linked to the official T3 Connect. Run 't3 connect logout', then run this again." >&2
    exit 1 ;;
esac
