import { invoke } from "@efkit/core";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import type { HealthCheckRegistry, HealthProbe } from "../health.module.js";
import type { HealthReport, HealthStatus, HealthServiceCheck } from "../types/health.js";

function check(name: string, run: () => Effect.Effect<boolean, unknown>) {
  return Effect.suspend(run).pipe(
    Effect.map((healthy) => {
      if (typeof healthy !== "boolean") {
        throw new TypeError(`Health service ${name} must return a boolean`);
      }
      return healthy;
    }),
    Effect.catchCauseIf(
      (cause) => !Cause.hasInterruptsOnly(cause),
      () =>
        Effect.as(
          Effect.logWarning("Health check failed").pipe(Effect.annotateLogs({ service: name })),
          false,
        ),
    ),
  );
}

export class HealthRegistry implements HealthCheckRegistry {
  readonly #probes: HealthProbe[] = [];

  constructor(private readonly checks: readonly HealthServiceCheck[] = []) {
    const names = new Set<string>();
    for (const { name } of checks) {
      if (typeof name !== "string" || name.trim() === "") {
        throw new TypeError("Health service name must be a nonempty string");
      }
      if (names.has(name)) {
        throw new TypeError(`Duplicate health service name: ${name}`);
      }
      names.add(name);
    }
  }

  add(probe: HealthProbe): void {
    if (typeof probe !== "function") {
      throw new TypeError("Health probe must be a function");
    }
    this.#probes.push(probe);
  }
  get probes(): readonly HealthProbe[] {
    return [...this.#probes];
  }

  check(): Effect.Effect<HealthReport, unknown> {
    const checks = this.checks;
    return Effect.gen({ self: this }, function* () {
      const services = new Map<string, { status: HealthStatus }>();
      const probes = this.probes;
      let healthy = true;
      for (const service of checks) {
        const available = yield* check(service.name, service.run);
        services.set(service.name, { status: available ? "healthy" : "unhealthy" });
        healthy = available && healthy;
      }
      for (const probe of probes) {
        const available = yield* check("probe", () => Effect.as(invoke(probe), true));
        healthy = available && healthy;
      }
      return { status: healthy ? "healthy" : "unhealthy", services: Object.fromEntries(services) };
    });
  }
}
