import type {
  ApplicationHookContext,
  ModuleContribution,
  ModuleLifecycle,
  ServiceClass,
} from "@effex/core/contracts";
import { createToken, Module } from "@effex/core";
import { Effect } from "effect";
import type { Command } from "../../contracts/abstracts/command.abstract.js";

interface CliOptions {
  readonly commands: readonly ServiceClass<Command>[];
}

const CommandCount = createToken<number>("cli/command-count");

@Module()
export class CliModule implements ModuleLifecycle {
  static configure(options: readonly CliOptions[]): ModuleContribution {
    const commands = options.flatMap((option) => option.commands);
    return {
      provide: [{ token: CommandCount, useValue: commands.length }],
      executions: commands.map((command) => ({
        inject: [command],
        execute: (handler: Command) => handler.execute(),
      })),
    };
  }

  onStartupInit(context: ApplicationHookContext) {
    return Effect.logDebug("CLI commands registered").pipe(
      Effect.annotateLogs({ commands: context.get(CommandCount) }),
    );
  }
}
