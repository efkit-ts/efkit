import type {
  ApplicationHookContext,
  ModuleConfig,
  LazyOptions,
  ModuleLifecycle,
  ServiceClass,
} from "@efkit/core/contracts";
import { createToken, invoke, Module, serviceKey } from "@efkit/core";
import { Effect } from "effect";
import type { Command } from "../../contracts/abstracts/command.abstract.js";

interface CliOptions {
  readonly commands: readonly ServiceClass<Command>[];
}

const Commands = createToken<readonly Command[]>("cli/commands");

@Module()
export class CliModule implements ModuleLifecycle<CliOptions> {
  static configure(options: LazyOptions<CliOptions>) {
    return { module: CliModule, options };
  }

  onStartupInit(config: ModuleConfig<CliOptions>, context: ApplicationHookContext) {
    const commands = config.registrations.flatMap(({ options }) => options?.commands ?? []);
    context.useLayer({
      token: Commands,
      *use() {
        const handlers: Command[] = [];
        for (const command of commands) {
          handlers.push(yield* serviceKey(command));
        }
        return handlers;
      },
    });
  }

  onStartupStart(_config: ModuleConfig<CliOptions>, context: ApplicationHookContext) {
    return Effect.logDebug("CLI commands registered").pipe(
      Effect.annotateLogs({ commands: context.get(Commands).length }),
    );
  }

  onApplicationExecute(_config: ModuleConfig<CliOptions>, context: ApplicationHookContext) {
    return Effect.forEach(
      context.get(Commands),
      (handler) => invoke((): unknown => handler.execute()),
      {
        discard: true,
      },
    );
  }
}
