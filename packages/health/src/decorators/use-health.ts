import type { Token } from "@effex/core/contracts";
import type { LazyOptions } from "@effex/core/extension";
import { Module, UseLayer, UseModule } from "@effex/core";
import { lazyModule } from "@effex/core/extension";
import { Get, UseHttp } from "@effex/http";
import { Effect } from "effect";
import { HttpServerResponse, type HttpRouter } from "effect/http";
import { HealthModule, type HealthModuleOptions } from "../health.module.js";
import { HealthController } from "../services/health-controller.js";
import { HealthRegistry } from "../services/health-registry.js";
import { healthReport } from "../services/health-report.js";
import { HealthProbes } from "../tokens/health-probes.js";

/** The routes `UseHealth` registers when it is decorated. */
export interface UseHealthRoutes {
  readonly path?: string;
  readonly livePath?: string;
  readonly readyPath?: string;
}

/** The routes, plus the probes as an object or as `{ inject, useFactory }`. */
export type UseHealthOptions<Deps extends readonly Token[] = readonly Token[]> = UseHealthRoutes &
  LazyOptions<Pick<HealthModuleOptions, "probes">, Deps>;

export function UseHealth<const Deps extends readonly Token[] = []>(
  options: UseHealthOptions<Deps> = {},
) {
  const {
    path = "/health",
    livePath = "/health/live",
    readyPath = "/health/ready",
    ...probeOptions
  } = options;
  for (const route of [path, livePath, readyPath]) {
    if (!route.startsWith("/") || /[?#\s]/.test(route)) {
      throw new TypeError("Health route paths must be absolute paths without queries or fragments");
    }
  }
  class Live {
    handle() {
      return HttpServerResponse.text("ok");
    }
  }

  class Ready {
    constructor(private readonly registry: HealthRegistry) {}

    handle() {
      return Effect.map(healthReport(this.registry), (report) =>
        report.status === "healthy"
          ? HttpServerResponse.text("ok")
          : HttpServerResponse.text("not ready", { status: 503 }),
      );
    }
  }

  class Report extends HealthController {}

  Get(path as HttpRouter.PathInput)(Report);
  Get(livePath as HttpRouter.PathInput)(Live);
  Get(readyPath as HttpRouter.PathInput)(Ready);

  @Module()
  @UseModule(
    lazyModule(
      HealthModule,
      probeOptions as LazyOptions<Pick<HealthModuleOptions, "probes">>,
      (resolved) => ({
        path,
        livePath,
        readyPath,
        probes: [...(resolved.probes ?? [])],
      }),
    ),
  )
  @UseLayer({
    token: Ready,
    inject: [HealthProbes],
    useFactory: (registry: HealthRegistry) => new Ready(registry),
  })
  @UseLayer({
    token: Report,
    inject: [HealthProbes],
    useFactory: (registry: HealthRegistry) => new Report(registry),
  })
  @UseHttp({ handlers: [Live, Ready, Report] })
  class HealthFeature {}

  return UseModule(HealthFeature);
}
