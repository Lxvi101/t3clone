# t3clone

Unofficial personal fork of [T3 Code](https://github.com/pingdotgg/t3code) with its own T3 Connect relay. Not affiliated with, endorsed by or maintained by T3 Tools, Inc.

This repository holds only the differences. For each stable T3 Code release, GitHub Actions checks out the original source, applies them, tests the result and ships it. There is no merged copy of T3 Code to keep in sync.

| Part | Where it runs | How it updates |
|---|---|---|
| Relay | `relay.<domain>` on Cloudflare, database on PlanetScale | Deployed by the workflow |
| Web app and machine sign-in | `app.<domain>` on Cloudflare | Deployed by the workflow |
| iPhone and iPad app | TestFlight, internal testers only | TestFlight, with Automatic Updates on |
| Mac app | This repository's releases | Its own updater |
| Linux machines | The official `t3` CLI, pointed at this relay | `t3 update` |

## What differs from T3 Code

- `config.json`: app name, app ID, machine limit (100 instead of 3), database size and region.
- `scripts/apply.mjs`: the edits. Each must match upstream's code an exact number of times, or the build stops. It also refuses any database size other than the one in `config.json`, because upstream's own setting is a large cluster.
- `overlay/`: files copied over the original, which are the icons and a relay module that replaces Axiom.

The relay's stored secrets are not encrypted with an AWS key, as upstream's are. Anyone with access to the Cloudflare account can read them.

## Setup

Have a domain whose DNS is on Cloudflare, then create these. `scripts/setup.sh` asks for each value.

1. **Cloudflare**: Workers Paid plan, R2 turned on, and an account API token that can edit Workers Scripts, Workers Routes, Queues, Hyperdrive, R2, Cloudflare Tunnel, DNS, Zone, Email Sending, Secrets Store and Account API Tokens.
2. **PlanetScale**: an organization with billing and a service token that can create and change databases.
3. **Clerk**: a production application on the domain.
   - Restrict sign-ups to your own addresses. Anyone who can sign up can use the relay.
   - JWT template `t3-relay` with the claims `{ "aud": "t3-code-relay" }`.
   - Public OAuth application, redirect `http://127.0.0.1:34338/callback`, scopes `openid profile email offline_access`.
   - Native API on, `t3code://app/` in the SSO redirect allowlist, and `t3code://app` in `allowed_origins`. See [upstream's guide](https://github.com/pingdotgg/t3code/blob/main/docs/operations/02_connect-setup.md#desktop-oauth-redirects).
4. **Apple**: an App Store Connect app with the bundle ID in `config.json`, an internal TestFlight group with automatic distribution, an App Store Connect API key with the Admin role, a push notification key, and a Developer ID certificate exported as `.p12`.

Then run:

```sh
./scripts/setup.sh
```

To add a Linux machine that already has `t3`:

```sh
./scripts/host.sh <domain> <Clerk publishable key> <Clerk OAuth client ID> <your email>
```

## When an update fails

The workflow opens an issue and stays on the last working version. Nothing is deployed unless every build and test passed. To see which edits no longer fit:

```sh
node scripts/check.mjs <path to a t3code clone> v0.1.19
```

Fix the edit in `scripts/apply.mjs`, push, and close the issue. The next scheduled run retries.

To test a version without shipping it, set the repository variable `T3CLONE_LIVE` to `false` and run the Release workflow by hand.
