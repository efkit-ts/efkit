import type { Effect } from "effect";
import type { EventContext } from "@effex/events";
import type { CliInvocationContext, CommandModel } from "./command.js";

export interface CliDispatchContext extends CliInvocationContext {
  readonly run: (args: readonly string[]) => Effect.Effect<unknown, unknown, unknown>;
}

export interface CommandDispatchContext extends EventContext<CommandModel> {
  readonly commandPath: readonly [string, string];
  readonly rawPayload: unknown;
}
