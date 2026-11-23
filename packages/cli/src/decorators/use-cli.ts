import { UseModule } from "@effex/core";
import { applyDecorators, metadata } from "@effex/core/extension";
import { EventModule, declareTransportEvent } from "@effex/events";
import { CliModule } from "../cli.module.js";
import { CommandLifecycle } from "../events/command-lifecycle.js";
import { CliInvocationHandler } from "../events/invocation-handler.js";
import { CliInvocationLifecycle } from "../events/invocation-lifecycle.js";
import { CliInvocationModule } from "../events/invocation.module.js";
import { declarations } from "../metadata/declarations.js";
import type { ModuleClass } from "@effex/core/contracts";
import type { UseCliOptions } from "../types/command.js";

export function UseCli(options: UseCliOptions): (target: ModuleClass) => void {
  @declareTransportEvent(Symbol("CLI invocation"))
  class Invocation extends CliInvocationHandler {}

  return applyDecorators(
    (target) => metadata.set(declarations.invocation, target, Invocation),
    UseModule(CliInvocationModule),
    UseModule(CliModule, options),
    UseModule(
      EventModule,
      { handlers: [Invocation], lifecycle: CliInvocationLifecycle },
      { shared: true },
    ),
    UseModule(EventModule, { ...options, lifecycle: CommandLifecycle }, { shared: true }),
  );
}
