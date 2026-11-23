import type { ConfigurableModule, ModuleContribution, ModuleGraph } from "@effex/core/contracts";
import { Module } from "@effex/core";
import { EventBus, EventModule } from "@effex/events";
import type { UseCliOptions } from "./types/command.js";
import { commandBindings } from "./commands/bindings.js";
import { runCommands } from "./commands/run.js";
import { CliInvocationHandler } from "./events/invocation-handler.js";
import { declarations } from "./metadata/declarations.js";

@Module<ConfigurableModule<UseCliOptions>>({ deps: [EventModule] })
export class CliModule {
  static configure(_options: readonly UseCliOptions[], graph: ModuleGraph): ModuleContribution {
    const bindings = commandBindings(graph, CliModule);
    const root = graph.root;
    // Plumbing handlers are class-keyed: the class itself is the invocation
    // envelope's event key (no public declaration, no symbol seam).
    const event = graph.metadata.get(declarations.invocation, root) ?? CliInvocationHandler;
    return {
      executions: [
        { inject: [EventBus], execute: (bus: EventBus) => runCommands(bus, bindings, root, event) },
      ],
    };
  }
}
