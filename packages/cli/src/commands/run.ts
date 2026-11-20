import { Effect } from "effect";
import { Command } from "effect/cli";
import { CliInvocationHandler } from "../events/invocation-handler.js";
import { CliInvocationLifecycle } from "../events/invocation-lifecycle.js";
import { CliInvocation } from "../services/cli-invocation.js";
import type { ModuleClass } from "@effex/core/contracts";
import type { EventBus, EventKey } from "@effex/events";
import type { CommandBinding } from "../types/binding.js";
import type { CliDispatchContext, CommandDispatchContext } from "../types/dispatch.js";

interface InvocationState {
  owner: ModuleClass | undefined;
  result: unknown;
}

function subcommand(bus: EventBus, binding: CommandBinding, name: string, state: InvocationState) {
  const { model, flags, event, owner } = binding;
  const dispatch = bus.prepareContextDispatch<CommandDispatchContext>(event, {
    source: "cli",
    module: owner,
  });
  const command = Command.make(model.command, flags, (rawPayload) =>
    Effect.suspend(() => {
      state.owner = owner;
      return dispatch((store) => ({
        input: model,
        commandPath: [name, model.command],
        rawPayload,
        payload: rawPayload,
        store,
        result: undefined,
      })).pipe(
        Effect.tap((result) =>
          Effect.sync(() => {
            state.result = result;
            state.owner = undefined;
          }),
        ),
        Effect.asVoid,
      );
    }),
  );
  return model.doc === undefined ? command : command.pipe(Command.withDescription(model.doc));
}

export const runCommands = Effect.fnUntraced(function* (
  bus: EventBus,
  bindings: readonly CommandBinding[],
  root: ModuleClass,
  invocationEvent: EventKey | undefined,
) {
  const input = yield* CliInvocation;
  const state: InvocationState = { owner: undefined, result: undefined };
  const command = Command.make(input.name).pipe(
    Command.withSubcommands(bindings.map((binding) => subcommand(bus, binding, input.name, state))),
  );
  const run = Command.runWith(command, { version: input.version });
  const options = { source: "cli", module: root };
  const dispatch = invocationEvent
    ? bus.prepareContextDispatch<CliDispatchContext>(invocationEvent, options)
    : bus.prepareEvent<CliDispatchContext>(
        Symbol("CLI invocation"),
        {
          owner: root,
          handler: new CliInvocationHandler(),
          before: CliInvocationLifecycle.before.map((name) => ({ name, hooks: [] })),
          after: CliInvocationLifecycle.after.map((name) => ({ name, hooks: [] })),
        },
        options,
      );
  yield* dispatch((store) => ({
    input,
    run: (args) => Effect.map(run(args), () => state.result),
    store,
    result: undefined,
  })).pipe(
    Effect.catchCause((cause) =>
      bus.reportError(cause, {
        ...options,
        module: state.owner ?? root,
        step: state.owner ? "cli.command" : "cli.invocation",
      }),
    ),
  );
});
