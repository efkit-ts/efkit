import { Duration, Effect } from "effect";
import { EventTimeoutError } from "../errors/event-timeout-error.js";
import { CurrentDeadline } from "./current-deadline.js";

/**
 * Gives `execution` the earliest deadline of `inherited` and the local
 * `budgets`, each measured from `now`. The execution is returned as it is
 * when no budget shortens the inherited deadline.
 */
export function applyDeadline<A, E, R>(
  execution: Effect.Effect<A, E, R>,
  event: string,
  now: number,
  inherited: number | undefined,
  ...budgets: readonly (number | undefined)[]
): Effect.Effect<A, E | EventTimeoutError, R> {
  let deadline = inherited;
  for (const budget of budgets) {
    if (budget !== undefined && (deadline === undefined || now + budget < deadline)) {
      deadline = now + budget;
    }
  }
  if (deadline === undefined || deadline === inherited) {
    return execution;
  }
  const remaining = Math.max(0, deadline - now);
  return Effect.timeoutOrElse(Effect.provideService(execution, CurrentDeadline, deadline), {
    duration: Duration.millis(remaining),
    orElse: () => Effect.fail(new EventTimeoutError({ event, timeout: remaining })),
  });
}
