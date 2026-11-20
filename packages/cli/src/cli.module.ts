import { Module } from "@effex/core";
import { EventBus, EventModule } from "@effex/events";
import { commandBindings } from "./commands/bindings.js";
import { runCommands } from "./commands/run.js";
import { CliInvocationHandler } from "./events/invocation-handler.js";
import { declarations } from "./metadata/declarations.js";
import type { ConfigurableModule, ModuleContribution, ModuleGraph } from "@effex/core/contracts";
import type { UseCliOptions } from "./types/command.js";

@Module<ConfigurableModule<UseCliOptions>>({ deps: [EventModule] })
export class CliModule {
  static configure(_options: readonly UseCliOptions[], graph: ModuleGraph): ModuleContribution {
    const bindings = commandBindings(graph, CliModule);
    const root = graph.root;
    const invocation = graph.metadata.get(declarations.invocation, root) ?? CliInvocationHandler;
    const event = EventModule.getHandlers(graph).includes(invocation)
      ? EventModule.getEvent(invocation, graph.metadata)
      : undefined;
    return {
      executions: [
        { inject: [EventBus], execute: (bus: EventBus) => runCommands(bus, bindings, root, event) },
      ],
    };
  }
}
