import type {
  ApplicationHookContext,
  ConfiguredModule,
  Class,
  MetadataReader,
  ModuleGraph,
  ModuleLifecycle,
  ModuleContext,
  LazyOptions,
} from "@efkit/core/contracts";
import { Module } from "@efkit/core";
import { metadata } from "@efkit/core/extension";
import { EventModule } from "@efkit/events";
import type { HttpPlan } from "./types/http-plan.js";
import type { HttpModuleOptions, HttpUse } from "./types/http.js";
import { planHttp } from "./features/plan-http.js";
import { serveHttp } from "./features/serve-http.js";
import { collectPayloads } from "./payload/collect-payloads.js";
import { getPayload } from "./payload/get-payload.js";
import { parserPlans } from "./payload/parser-plans.js";
import { registeredRoutes } from "./routing/registered-routes.js";

declare module "@efkit/core" {
  interface ApplicationModuleSettings {
    readonly http: {
      /**
       * Headers added to every response the HTTP server writes, including static files, error
       * responses and the built-in 404, unless the response already has them.
       */
      readonly headers?: Readonly<Record<string, string>>;
    };
  }
}

@Module({ namespace: "efkit", name: "http", deps: [EventModule] })
export class HttpModule implements ModuleLifecycle<HttpModuleOptions> {
  #plan: HttpPlan | undefined;

  static getRoutes(graph: ModuleGraph) {
    const uses = graph.uses.filter((use) => use.module === HttpModule) as readonly HttpUse[];
    return registeredRoutes(uses, graph.metadata);
  }

  static getPayload(target: Class, reader: MetadataReader = metadata) {
    return getPayload(target, reader);
  }

  static configure(
    options: LazyOptions<HttpModuleOptions>,
  ): ConfiguredModule<typeof HttpModule, HttpModuleOptions> {
    return { module: HttpModule, options };
  }

  onStartupInit(module: ModuleContext<HttpModuleOptions>, app: ApplicationHookContext) {
    const { uses } = module;
    const routes = registeredRoutes(uses, app.metadata);
    const payloads = collectPayloads(uses, app.metadata, routes);
    const parsers = parserPlans(uses, routes, (handler) => payloads.get(handler));
    const settings = module.hasModuleSetting("http") ? module.getModuleSetting("http") : undefined;
    const plan = planHttp(uses, app, routes, payloads, parsers.bindings, settings?.headers);
    for (const { owner, provider } of parsers.providers) {
      module.useLayer(
        provider,
        uses.find((use) => use.owner === owner)!,
      );
    }
    if (plan.manual) {
      module.useLayer(plan.manual.options!.routes!, plan.manual);
    }
    this.#plan = plan;
  }

  onStartupStart(module: ModuleContext<HttpModuleOptions>) {
    return serveHttp(this.#plan!, module);
  }
}
