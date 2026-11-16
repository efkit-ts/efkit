import { Module } from "@effex/core";
import type { ModuleContribution, ServiceClass } from "@effex/core/contracts";
import type { Command } from "../../contracts/abstracts/command.abstract.js";

interface CliOptions {
  readonly commands: readonly ServiceClass<Command>[];
}

@Module()
export class CliModule {
  static configure(options: readonly CliOptions[]): ModuleContribution {
    return {
      executions: options.flatMap((option) =>
        option.commands.map((command) => ({
          inject: [command],
          execute: (handler: Command) => handler.execute(),
        })),
      ),
    };
  }
}
