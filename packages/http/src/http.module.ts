import type {
  ApplicationHookContext,
  ConfiguredModule,
  Class,
  MetadataReader,
  ModuleGraph,
  ModuleLifecycle,
  ModuleContext,
  ModuleFactoryArguments,
  ModuleFactoryInject,
  Token,
} from "@effex/core/contracts";
import { Module } from "@effex/core";
import { metadata } from "@effex/core/extension";
import { EventModule } from "@effex/events";
import type { HttpPlan } from "./types/http-plan.js";
import type { HttpModuleOptions, HttpUse } from "./types/http.js";
import { planHttp } from "./features/plan-http.js";
import { serveHttp } from "./features/serve-http.js";
import { collectPayloads } from "./payload/collect-payloads.js";
import { getPayload } from "./payload/get-payload.js";
import { parserPlans } from "./payload/parser-plans.js";
import { registeredRoutes } from "./routing/registered-routes.js";

@Module({ deps: [EventModule] })
export class HttpModule implements ModuleLifecycle<HttpModuleOptions> {
  #plan: HttpPlan | undefined;

  static getRoutes(graph: ModuleGraph) {
    const uses = graph.uses.filter((use) => use.module === HttpModule) as readonly HttpUse[];
    return registeredRoutes(uses, graph.metadata);
  }

  static getPayload(target: Class, reader: MetadataReader = metadata) {
    return getPayload(target, reader);
  }

  static configure<const Deps extends readonly Token[] = []>(
    factory: (...dependencies: ModuleFactoryArguments<Deps>) => HttpModuleOptions,
    ...[inject]: ModuleFactoryInject<Deps>
  ): ConfiguredModule<typeof HttpModule, HttpModuleOptions> {
    return {
      module: HttpModule,
      factory: factory as (...values: never[]) => HttpModuleOptions,
      ...(inject ? { inject } : {}),
    };
  }

  onStartupInit(module: ModuleContext<HttpModuleOptions>, app: ApplicationHookContext) {
    const { uses } = module;
    const routes = registeredRoutes(uses, app.metadata);
    const payloads = collectPayloads(uses, app.metadata, routes);
    const parsers = parserPlans(uses, routes, (handler) => payloads.get(handler));
    const plan = planHttp(uses, app, routes, payloads, parsers.bindings);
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
