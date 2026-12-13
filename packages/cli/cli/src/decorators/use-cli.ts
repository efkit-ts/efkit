import { UseModule } from "@efkit/core";
import { createDecorator, SetMetadata } from "@efkit/core/extension";
import { EventModule } from "@efkit/events";
import type { UseCliOptions } from "../types/command.js";
import { CliModule } from "../cli.module.js";
import { CommandLifecycle } from "../events/command-lifecycle.js";
import { CliInvocationHandler } from "../events/invocation-handler.js";
import { CliInvocationLifecycle } from "../events/invocation-lifecycle.js";
import { CliInvocationModule } from "../events/invocation.module.js";
import { declarations } from "../metadata/declarations.js";

/** The options, or a generator that reads what it needs. */
export const UseCli = createDecorator<UseCliOptions>({
  name: "UseCli",
  input: "options-first",
  decorate: (options) => {
    class Invocation extends CliInvocationHandler {}
    const invocationEvents = { handlers: [Invocation], lifecycle: CliInvocationLifecycle };

    return [
      SetMetadata(declarations.invocation, Invocation),
      UseModule(CliInvocationModule),
      UseModule(CliModule.configure(options)),
      UseModule(EventModule.configure(invocationEvents), { shared: true }),
      UseModule(
        EventModule.configure(function* () {
          return { ...(yield* options), lifecycle: CommandLifecycle };
        }),
        { shared: true },
      ),
    ];
  },
});
