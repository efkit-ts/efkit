import type { JsonPointer } from "@efkit/change-tracker";
import type { Class } from "@efkit/core";
import type { DefinedMachine, MachineBinding, TransitionTable } from "../types/state-machine.js";
import { compileTransitions } from "../services/compile-transitions.js";
import { dispatchTransition } from "../services/dispatch-transition.js";

/**
 * Defines a state machine of an entity's field from its commands. The result
 * is the token to resolve the machine with, `serviceKey(orderFlow)`, and
 * carries the event of each command, `orderFlow.pay`, for handlers to
 * subscribe to.
 *
 * @example
 * const orderFlow = defineStateMachine(Order, "/status", {
 *   pay: { from: "pending", to: "paid", guard: (order, input: { amount: number }) => order.reserved >= input.amount },
 * });
 */
export function defineStateMachine<
  T extends object,
  F extends JsonPointer<T>,
  const S extends TransitionTable<T, F>,
>(entity: Class<T>, field: F & JsonPointer<T>, transitions: S): DefinedMachine<T, F, S> {
  const machine = compileTransitions(entity, field, transitions);
  class Dispatch {
    readonly #tracker: MachineBinding["tracker"];

    constructor(binding: MachineBinding) {
      this.#tracker = binding.tracker;
    }

    transition(command: string, copy: never, input?: unknown) {
      return dispatchTransition(machine, this.#tracker, command, copy, input);
    }
  }
  const definition = Dispatch as unknown as DefinedMachine<T, F, S>;
  const describe = (value: unknown): PropertyDescriptor => ({
    value,
    enumerable: false,
    writable: false,
    configurable: false,
  });
  Object.defineProperties(Dispatch, {
    name: describe(`${machine.name}StateMachine`),
    entity: describe(entity),
    field: describe(field),
    events: describe(Object.freeze(machine.events)),
    pairs: describe(Object.freeze(machine.pairs)),
  });
  for (const [command, spec] of machine.commands) {
    Object.defineProperty(Dispatch, command, describe(spec.event));
  }
  return definition;
}
