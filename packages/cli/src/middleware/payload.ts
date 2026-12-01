import type { Schema } from "effect";
import { EventPriority, Middleware, OnStage } from "@effex/events";
import { Effect } from "effect";
import { CliError } from "effect/cli";
import type { CommandDispatchContext } from "../types/dispatch.js";
import { CommandLifecycle } from "../events/command-lifecycle.js";

@Middleware()
export class CliPayloadMiddleware {
  @OnStage(CommandLifecycle, "validate", { priority: EventPriority.FIRST, prepend: true })
  validate(
    context: CommandDispatchContext,
    options: { readonly decode: (input: unknown) => Effect.Effect<unknown, Schema.SchemaError> },
  ) {
    return options.decode(context.rawPayload).pipe(
      Effect.mapError(
        (error) =>
          new CliError.ShowHelp({
            commandPath: context.commandPath,
            errors: [new CliError.ValidationError({ message: error.message })],
          }),
      ),
      Effect.tap((payload) =>
        Effect.sync(() => {
          context.payload = payload;
        }),
      ),
    );
  }
}
