import type { ChangeSet } from "@efkit/change-tracker";
import { valueAt } from "@efkit/change-tracker";
import type { MachineToken } from "../types/state-machine.js";
import type { ChangeQuery } from "./compile-transitions.js";
import { IllegalTransition } from "../errors/illegal-transition.js";
import { leads } from "../lib/leads.js";

const read = valueAt as (entity: unknown, path: string) => unknown;

/**
 * The first state-field change in `change` that no command of `machines`
 * leads along, or `undefined` when every one does. A change touches a machine
 * when its entity is an instance of the machine's class and the state field
 * changed; the end state must be reachable from the start state through the
 * declared transitions. A creation may start in any state, and a deletion
 * leaves none.
 */
export function verifyChange(
  change: ChangeSet<unknown>,
  machines: readonly MachineToken[],
): IllegalTransition | undefined {
  if (change.op !== "update") {
    return undefined;
  }
  const entity = change.after ?? change.before;
  for (const machine of machines) {
    if (
      !(entity instanceof machine.entity) ||
      !(change as unknown as ChangeQuery).has(machine.field)
    ) {
      continue;
    }
    const from = read(change.before, machine.field) ?? null;
    const to = read(change.after, machine.field) ?? null;
    if (!leads(machine.pairs, from, to)) {
      return new IllegalTransition({
        machine: machine.entity.name,
        field: machine.field,
        from,
        to,
      });
    }
  }
  return undefined;
}
