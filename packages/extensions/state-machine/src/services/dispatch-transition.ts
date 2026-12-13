import type { Tracked } from "@efkit/change-tracker";
import { ChangeSet, ChangeTrackerService, valueAt } from "@efkit/change-tracker";
import { Equal, Effect } from "effect";
import type { CompiledMachine } from "./compile-transitions.js";
import { GuardRejected } from "../errors/guard-rejected.js";
import { IllegalTransition } from "../errors/illegal-transition.js";
import { ReentrantTransition } from "../errors/reentrant-transition.js";
import { UnknownCommand } from "../errors/unknown-command.js";

/** Reads a state field that only the definition knows. */
const read = valueAt as (entity: unknown, path: string) => unknown;

/** The tracked copies whose transition is being notified: a handler of one cannot dispatch on it again. */
const inFlight = new WeakSet<object>();

/**
 * Runs one command on a tracked copy: verify the state and the guard, write
 * the state, then notify the registration's handlers of that change alone.
 * A refusal fails before anything is written. The copy keeps the transition
 * in its own change, so a later notification of the copy still shows it.
 */
export function dispatchTransition(
  machine: CompiledMachine,
  tracker: ChangeTrackerService,
  command: string,
  copy: Tracked<object>,
  input?: unknown,
): Effect.Effect<ChangeSet<unknown>, unknown> {
  return Effect.suspend(() => {
    const spec = machine.commands.get(command);
    if (spec === undefined) {
      return Effect.fail(new UnknownCommand({ machine: machine.name, command }));
    }
    if (inFlight.has(copy)) {
      return Effect.fail(new ReentrantTransition({ machine: machine.name, command }));
    }
    const before = copy.$snapshot();
    const state = before === null ? undefined : read(before, machine.field);
    if (!spec.from.some((expected) => Equal.equals(state, expected))) {
      return Effect.fail(
        new IllegalTransition({
          machine: machine.name,
          field: machine.field,
          command,
          from: state ?? null,
          to: spec.to,
          expected: spec.from,
        }),
      );
    }
    // The guard reads a copy, so that a write in it cannot reach the tracked one.
    if (spec.guard !== undefined) {
      let accepted: boolean;
      try {
        accepted = spec.guard(before as never, input as never);
      } catch (error) {
        return Effect.fail(error);
      }
      if (!accepted) {
        return Effect.fail(
          new GuardRejected({ machine: machine.name, command, from: state ?? null, to: spec.to }),
        );
      }
    }
    try {
      // `$add` creates the field of a copy that has none yet; `$replace` writes an existing one.
      const write = Reflect.get(copy, state === undefined ? "$add" : "$replace") as (
        path: string,
        value: unknown,
      ) => void;
      write.call(copy, machine.field, spec.to);
    } catch (error) {
      return Effect.fail(error);
    }
    // The registration is notified of the transition alone whatever the copy ignores.
    const after = copy.$snapshot();
    const change = new ChangeSet<unknown>({ op: "update", before, after });
    inFlight.add(copy);
    return Effect.as(
      Effect.ensuring(
        tracker.notifyEffect([change], input),
        Effect.sync(() => inFlight.delete(copy)),
      ),
      change,
    );
  });
}
