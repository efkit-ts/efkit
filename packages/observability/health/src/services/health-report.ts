import { ApplicationReadiness } from "@efkit/core/extension";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import type { HealthReport } from "../types/health.js";
import type { HealthRegistry } from "./health-registry.js";

export function healthReport(registry: HealthRegistry): Effect.Effect<HealthReport, unknown> {
  return Effect.flatMap(Effect.serviceOption(ApplicationReadiness), (service) =>
    Effect.andThen(service._tag === "Some" ? service.value.ready : Effect.void, registry.check()),
  ).pipe(
    Effect.catchCauseIf(
      (cause) => !Cause.hasInterruptsOnly(cause),
      () =>
        Effect.as(Effect.logWarning("Health readiness check failed"), {
          status: "unhealthy" as const,
          services: {},
        }),
    ),
  );
}
