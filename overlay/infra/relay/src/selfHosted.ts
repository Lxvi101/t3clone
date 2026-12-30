// Replaces RelayObservability from ./observability.ts for a relay without an Axiom account.
// Same shape, so worker.ts and alchemy.run.ts need only a different import. Traces go nowhere.
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Output from "alchemy/Output";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";

import { relayResourceNameForStage } from "./deploymentConfig.ts";

// `.invalid` never resolves (RFC 6761).
const text = (name: string, value: string) => Output.named(Output.literal(value), name);
const token = (name: string) => ({
  token: Output.named(Output.literal(Redacted.make("disabled")), name),
});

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
