import type { ModuleClass, Token } from "@efkit/core/contracts";
import type { LazyOptions } from "@efkit/core/extension";
import { UseModule } from "@efkit/core";
import { applyDecorators, lazyModule, SetMetadata } from "@efkit/core/extension";
import { EventModule } from "@efkit/events";
import type { UseCliOptions } from "../types/command.js";
import { CliModule } from "../cli.module.js";
import { CommandLifecycle } from "../events/command-lifecycle.js";
import { CliInvocationHandler } from "../events/invocation-handler.js";
import { CliInvocationLifecycle } from "../events/invocation-lifecycle.js";
import { CliInvocationModule } from "../events/invocation.module.js";
import { declarations } from "../metadata/declarations.js";

export function UseCli<const Deps extends readonly Token[] = []>(
  options: LazyOptions<UseCliOptions, Deps>,
): (target: ModuleClass) => void {
  class Invocation extends CliInvocationHandler {}
  const invocationEvents = { handlers: [Invocation], lifecycle: CliInvocationLifecycle };

  return applyDecorators(
    SetMetadata(declarations.invocation, Invocation),
    UseModule(CliInvocationModule),
    UseModule(lazyModule(CliModule, options)),
    UseModule(
      EventModule.configure(() => invocationEvents),
      { shared: true },
    ),
    UseModule(
      lazyModule(EventModule, options, (resolved) => ({
        ...resolved,
        lifecycle: CommandLifecycle,
      })),
      { shared: true },
    ),
  );
}
