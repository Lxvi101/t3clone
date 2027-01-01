# Fleet

Unofficial personal fork of [T3 Code](https://github.com/pingdotgg/t3code) with its own T3 Connect relay. Not affiliated with, endorsed by or maintained by T3 Tools, Inc.

This repository holds only the differences. For each stable T3 Code release, GitHub Actions checks out the original source, applies them, tests the result and ships it. There is no merged copy of T3 Code to keep in sync.

| Part | Where it runs | How it updates |
|---|---|---|
| Relay | `relay.<domain>` on Cloudflare | Deployed by the workflow |
| Relay database | Postgres on your own server, run by Dokploy | Migrated by the workflow |
| Web app and machine sign-in | `app.<domain>` on Cloudflare | Deployed by the workflow |
| iPhone and iPad app | TestFlight, internal testers only | TestFlight, with Automatic Updates on |
| Mac and Windows apps | This repository's releases | Their own updater |
| Linux machines | The `fleet` command, from this repository's releases | `fleet update`, or from the app |

## What differs from T3 Code

- `config.json`: app name, command, port, app ID, machine limit (100 instead of 3) and the region the relay runs in, which should be near the database.
- `scripts/apply.mjs`: the edits. Each must match upstream's code an exact number of times, or the build stops. It also refuses to build a relay that could create upstream's PlanetScale database, which is a large cluster.
- `scripts/rename.mjs`: renames T3 Code everywhere else, so both can run on one machine without sharing anything. Fleet has its own command (`fleet`), data folder (`~/.fleet`), settings (`FLEET_…`), service (`fleet.service`), links (`fleet://`) and port (3783). The cloud resources and the bundle ID still use the old name, `t3clone`.
- `overlay/`: files copied over the original, which are the icons (drawn by `scripts/icons.mjs` from the shape in `scripts/mark.mjs`), a relay module that replaces PlanetScale and Axiom, and the script that migrates the database.

The relay's stored secrets are not encrypted with an AWS key, as upstream's are. Anyone with access to the Cloudflare account can read them.

## Setup

Have a domain whose DNS is on Cloudflare, then create these. `scripts/setup.sh` asks for each value.

1. **Cloudflare**: R2 turned on, and an API token limited to your account and domain. On the account, it needs Workers Scripts, Workers R2 Storage, Queues, Hyperdrive, Cloudflare Tunnel, Secrets Store and API Tokens (Edit), and Connectivity Directory (Admin). On the domain, it needs DNS and Workers Routes (Edit), and Zone (Read). Start on the free Workers plan. It allows 10 ms of processing per request, and the relay needs more than that after a quiet spell. If sign-ins or connections fail with error 1102, switch to Workers Paid.
2. **Dokploy**: a Compose service whose name starts with `t3clone`, using this repository and `database/compose.yml`, with `COMPOSE_PROFILES=tunnel` in its environment. Deploy it. Its tunnel restarts until `setup.sh` gives it a key.
3. **Clerk**: a production application on the domain.
   - Restrict sign-ups to your own addresses. Anyone who can sign up can use the relay.
   - JWT template `t3-relay` with the claims `{ "aud": "t3-code-relay" }`.
   - Public OAuth application, redirect `http://127.0.0.1:34338/callback`, scopes `openid profile email offline_access`.
   - Native API on, `fleet://app/` in the SSO redirect allowlist, and `fleet://app` in `allowed_origins`. See [upstream's guide](https://github.com/pingdotgg/t3code/blob/main/docs/operations/02_connect-setup.md#desktop-oauth-redirects).
4. **Apple**: an app group `group.<bundle ID>`, and three App IDs that have it assigned: the bundle ID in `config.json`, and the same with `.widgets` and `.sharing`. Xcode cannot assign the group itself when it signs in with an API key. The first one also needs Associated Domains, Push Notifications and Sign In with Apple. Then an App Store Connect app, an internal TestFlight group with automatic distribution, an App Store Connect API key with the Admin role, a push notification key, and two certificates exported as `.p12`: Developer ID Application for the Mac app, and Apple Distribution for TestFlight. Both expire, Apple Distribution after a year. Releases then fail until you store new ones with `setup.sh`.

Then run:

```sh
./scripts/setup.sh
```

To be told about each release and each failure, store a push address as the secret `DING_URL`. Any address that takes a JSON `title` and `message` works.

## Add a machine

On a Mac or Windows PC, install the app from this repository's releases and sign in. The Windows app is not signed, so Windows warns when you first install it: choose More info, then Run anyway.

On Linux, install the command and ask to join your account, then approve it in the app if the code matches:

```sh
curl -fsSL https://app.<domain>/install.sh | sh
fleet connect --for <your email>
```

This also starts Fleet in the background and after every restart. An official T3 Code on the same machine keeps running next to it. Its threads stay there.

## The database

It opens no ports and has no public address. A Cloudflare Tunnel connects it to [Workers VPC](https://developers.cloudflare.com/workers-vpc/), which only this Cloudflare account can use. Workers VPC is in beta and free for now.

It holds who owns which machine, device registrations and push state. Threads never go there. If the server is down, devices connected through T3 Connect drop off within about an hour and cannot come back until it is up. Machines paired directly over Tailscale or the local network keep working, so keep one such route.

The server keeps one backup per weekday in the `backups` volume. Copy them elsewhere if losing the server matters: without them, every machine has to be linked again.

## When an update fails

The workflow opens an issue and stays on the last working version. Nothing is deployed unless every build and test passed. To see which edits no longer fit:

```sh
node scripts/check.mjs <path to a t3code clone> v0.1.19
```

Fix the edit in `scripts/apply.mjs`, push, and close the issue. The next scheduled run retries.

To test a change without shipping it, push it to another branch and run the Release workflow there. Only `main` deploys.

To ship a change of your own before the next T3 Code release, run the Release workflow on `main` with `replace` on. Installed Mac and Windows apps don't notice, because the version stays the same, so install those again by hand.
