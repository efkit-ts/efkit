import type { ChangeContext, ChangeSet, CompositeChangeContext } from "@efkit/change-tracker";
import { EventChangeSets } from "@efkit/change-tracker";
import { ChangeLifecycle } from "@efkit/change-tracker";
import { Middleware, OnStage } from "@efkit/events";
import { Effect } from "effect";
import type { IllegalTransition } from "../errors/illegal-transition.js";
import type { MachineToken } from "../types/state-machine.js";
import { verifyChange } from "../services/verify-change.js";

type Notified = ChangeContext<unknown, unknown> | CompositeChangeContext<unknown>;

/** The first state-field change a notification carries that its machines do not lead along. */
function illegalIn(
  input: unknown,
  machines: readonly MachineToken[],
): IllegalTransition | undefined {
  if (input instanceof EventChangeSets) {
    for (const token of input.keys()) {
      const illegal = verifyChange(input.get(token), machines);
      if (illegal !== undefined) {
        return illegal;
      }
    }
    return undefined;
  }
  return verifyChange(input as ChangeSet<unknown>, machines);
}

/**
 * Rejects a change handler's run when the change it was notified of moved a
 * state field along no declared transition: a write that went past dispatch.
 * `@UseStateMachine({ verify: true })` attaches it with the registration's
 * machines as parameters.
 */
@Middleware()
export class VerifyTransitions {
  @OnStage(ChangeLifecycle, "match")
  verify(context: Notified, machines: readonly MachineToken[]) {
    const illegal = illegalIn(context.input, machines);
    return illegal === undefined ? Effect.void : Effect.fail(illegal);
  }
}
