import type { ModuleClass } from "@effex/core/contracts";
import { UseModule } from "@effex/core";
import { applyDecorators, metadata } from "@effex/core/extension";
import { EventModule } from "@effex/events";
import type { UseCliOptions } from "../types/command.js";
import { CliModule } from "../cli.module.js";
import { CommandLifecycle } from "../events/command-lifecycle.js";
import { CliInvocationHandler } from "../events/invocation-handler.js";
import { CliInvocationLifecycle } from "../events/invocation-lifecycle.js";
import { CliInvocationModule } from "../events/invocation.module.js";
import { declarations } from "../metadata/declarations.js";

export function UseCli(options: UseCliOptions): (target: ModuleClass) => void {
  class Invocation extends CliInvocationHandler {}
  const invocationEvents = { handlers: [Invocation], lifecycle: CliInvocationLifecycle };
  const commandEvents = { ...options, lifecycle: CommandLifecycle };

  return applyDecorators(
    (target) => metadata.set(declarations.invocation, target, Invocation),
    UseModule(CliInvocationModule),
    UseModule(CliModule.configure(() => options)),
    UseModule(
      EventModule.configure(() => invocationEvents),
      { shared: true },
    ),
    UseModule(
      EventModule.configure(() => commandEvents),
      { shared: true },
    ),
  );
}
