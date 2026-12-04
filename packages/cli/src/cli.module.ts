import type {
  ApplicationHookContext,
  ConfiguredModule,
  ModuleConfig,
  ModuleFactoryArguments,
  ModuleFactoryInject,
  Token,
} from "@efkit/core/contracts";
import { createToken, Module, ModuleInfo, serviceKey } from "@efkit/core";
import { EventBus, EventModule } from "@efkit/events";
import type { UseCliOptions } from "./types/command.js";
import { commandBindings } from "./commands/bindings.js";
import { runCommands } from "./commands/run.js";
import { CliInvocationHandler } from "./events/invocation-handler.js";
import { declarations } from "./metadata/declarations.js";

const Execution = createToken<() => ReturnType<typeof runCommands>>("cli/execution");

@Module({ deps: [EventModule] })
export class CliModule {
  static configure<const Deps extends readonly Token[] = []>(
    factory: (...dependencies: ModuleFactoryArguments<Deps>) => UseCliOptions,
    ...[inject]: ModuleFactoryInject<Deps>
  ): ConfiguredModule<typeof CliModule, UseCliOptions> {
    return {
      module: CliModule,
      factory: factory as (...values: never[]) => UseCliOptions,
      ...(inject ? { inject } : {}),
    };
  }

  onStartupInit(_config: ModuleConfig<UseCliOptions>, context: ApplicationHookContext): void {
    const graph = context.get(ModuleInfo).graph;
    const bindings = commandBindings(graph, CliModule);
    const root = graph.root;
    // Plumbing handlers are class-keyed: the class itself is the invocation
    // envelope's event key (no public declaration, no symbol seam).
    const event = graph.metadata.get(declarations.invocation, root) ?? CliInvocationHandler;
    context.useLayer({
      token: Execution,
      *use() {
        const bus = yield* serviceKey(EventBus);
        return () => runCommands(bus, bindings, root, event);
      },
    });
  }

  onApplicationExecute(_config: ModuleConfig<UseCliOptions>, context: ApplicationHookContext) {
    return context.get(Execution)();
  }
}
