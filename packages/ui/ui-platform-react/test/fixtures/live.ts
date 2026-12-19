import { Effect, Stream, SubscriptionRef } from "effect";

/** What a test shares with the component: a value to watch, and how many streams are closed. */
export const live = {
  ref: Effect.runSync(SubscriptionRef.make(0)),
  closes: 0,
  closed: () =>
    Effect.sync(() => {
      live.closes += 1;
    }),
  /** The ref's changes: the first element is the value now. */
  changes: () => Stream.ensuring(SubscriptionRef.changes(live.ref), live.closed()),
};
