/** Extreme `priority` values for `@On` and `@OnStage`: larger priorities run first. */
export const EventPriority = {
  /** Runs before every other registration. */
  FIRST: Number.MAX_VALUE,
  /** Runs after every other registration, e.g. a final check. */
  LAST: -Number.MAX_VALUE,
} as const;
