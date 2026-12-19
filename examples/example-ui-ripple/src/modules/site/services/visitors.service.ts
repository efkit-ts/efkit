import type { Stream } from "effect";
import { Effect, SubscriptionRef } from "effect";

/** Counts visits since the server started: one instance serves every request. */
export class VisitorsService {
  readonly #visits = Effect.runSync(SubscriptionRef.make(0));

  /** Counts one visit. */
  next(): Effect.Effect<number> {
    return SubscriptionRef.updateAndGet(this.#visits, (visits) => visits + 1);
  }

  /** The count now, and again after every visit: what every open page follows. */
  get visits(): Stream.Stream<number> {
    return SubscriptionRef.changes(this.#visits);
  }
}
