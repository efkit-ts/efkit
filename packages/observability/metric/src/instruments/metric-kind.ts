/** The instrument a `@Metric` declaration records. */
export const MetricKind = Object.freeze({
  /** Counts completed executions, with an `outcome` attribute of `success` or `failure`. */
  Counter: "counter",
  /** Records execution durations in milliseconds as a histogram, with an `outcome` attribute. */
  Timer: "timer",
  /** Gauges the executions currently in progress. */
  InFlight: "in-flight",
} as const);

export type MetricKind = (typeof MetricKind)[keyof typeof MetricKind];
