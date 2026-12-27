import { Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { createDecorator } from "@efkit/core/extension";
import { Get, UseHttp } from "@efkit/http";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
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

/** The probes, as an object or as a generator that reads what it needs. */
export type UseHealthOptions = Pick<HealthModuleOptions, "probes">;

export const UseHealth = createDecorator<UseHealthOptions, UseHealthRoutes | undefined>({
  name: "UseHealth",
  input: "options-first",
  defaults: {},
  decorate: (options, routes) => {
    const {
      path = "/health",
      livePath = "/health/live",
      readyPath = "/health/ready",
    } = routes ?? {};
    for (const route of [path, livePath, readyPath]) {
      if (!route.startsWith("/") || /[?#\s]/.test(route)) {
        throw new TypeError(
          "Health route paths must be absolute paths without queries or fragments",
        );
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
    @UseModule(HealthModule)
    @UseLayer({
      token: Ready,
      *use() {
        return new Ready(yield* serviceKey(HealthProbes));
      },
    })
    @UseLayer({
      token: Report,
      *use() {
        return new Report(yield* serviceKey(HealthProbes));
      },
    })
    @UseHttp({ handlers: [Live, Ready, Report] })
    class HealthFeature {}

    return [
      // Configured on the declaring module, so a generator reads its providers.
      UseModule(
        HealthModule.configure(function* () {
          return { path, livePath, readyPath, probes: [...((yield* options).probes ?? [])] };
        }),
      ),
      UseModule(HealthFeature),
    ];
  },
});
