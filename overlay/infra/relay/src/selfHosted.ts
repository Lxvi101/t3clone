// Stand-ins for the parts of the relay that need a PlanetScale or Axiom account. Same shapes as
// in ./db.ts and ./observability.ts, so worker.ts and alchemy.run.ts only point here instead.
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Output from "alchemy/Output";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";

import { relayResourceNameForStage } from "./deploymentConfig.ts";

const text = (name: string, value: string) => Output.named(Output.literal(value), name);
const token = (name: string) => ({
  token: Output.named(Output.literal(Redacted.make("disabled")), name),
});

/** Only read for PlanetScale's CPU metrics, which stay off without a metrics token. */
export const PlanetscaleDatabase = Effect.succeed({
  database: {
    name: text("DATABASE_NAME", "relay"),
    organization: text("DATABASE_ORGANIZATION", "self-hosted"),
    defaultBranch: text("DATABASE_BRANCH", "main"),
  },
  branch: undefined as { readonly name: Output.Output<string, never> } | undefined,
});

/** Postgres on your own server, reached through a Cloudflare Tunnel that only this may use. */
export const RelayHyperdrive = Effect.gen(function* () {
  return yield* Cloudflare.Hyperdrive.Connection("RelayHyperdrive", {
    origin: {
      scheme: "postgres",
      host: yield* Config.NonEmptyString("RELAY_DB_HOST"),
      database: "relay",
      user: "relay",
      password: yield* Config.Redacted("RELAY_DB_PASSWORD"),
      accessClientId: yield* Config.Redacted("RELAY_DB_ACCESS_ID"),
      accessClientSecret: yield* Config.Redacted("RELAY_DB_ACCESS_SECRET"),
    },
    caching: { disabled: true },
    // Cloudflare's free plan allows 20.
    originConnectionLimit: 15,
  });
});

// Traces, logs and metrics go nowhere: `.invalid` never resolves (RFC 6761).
export const RelayObservability = Effect.gen(function* () {
  const { stage } = yield* Alchemy.Stack;
  const { accountId } = yield* yield* Cloudflare.CloudflareEnvironment;

  const mobileSourceMaps = yield* Cloudflare.R2.Bucket("MobileSourceMapsBucket", {
    name: relayResourceNameForStage("t3-code-mobile-sourcemaps", stage),
    forceDestroy: stage !== "prod",
  });
  const analyticsToken = yield* Cloudflare.ApiToken.AccountApiToken("RelayAnalyticsToken", {
    name: relayResourceNameForStage("t3-code-relay-analytics-read", stage),
    policies: [
      {
        effect: "allow",
        permissionGroups: ["Account Analytics Read"],
        resources: { [`com.cloudflare.api.account.${accountId}`]: "*" },
      },
    ],
  });

  return {
    traces: {
      name: text("OBSERVABILITY_TRACES_NAME", "disabled"),
      otelTracesEndpoint: text("OBSERVABILITY_TRACES_URL", "https://traces.invalid/"),
    },
    mobileLogs: {
      name: text("OBSERVABILITY_LOGS_NAME", "disabled"),
      otelLogsEndpoint: text("OBSERVABILITY_LOGS_URL", "https://logs.invalid/"),
    },
    mobileMetrics: {
      name: text("OBSERVABILITY_METRICS_NAME", "disabled"),
      otelMetricsEndpoint: text("OBSERVABILITY_METRICS_URL", "https://metrics.invalid/"),
    },
    mobileIngestToken: token("OBSERVABILITY_MOBILE_TOKEN"),
    clientIngestToken: token("OBSERVABILITY_CLIENT_TOKEN"),
    mobileTelemetryIngestToken: token("OBSERVABILITY_TELEMETRY_TOKEN"),
    mobileSourceMaps,
    analyticsToken,
  } as const;
});
