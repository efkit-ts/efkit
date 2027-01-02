export interface MetricOptions {
  /** The metric name exported to the installed metrics exporter. */
  readonly name: string;
  readonly description?: string;
  /** Static attributes added to every measurement. */
  readonly attributes?: Readonly<Record<string, string>>;
  /**
   * Stages of the handler's lifecycle to measure separately, each with a `stage` attribute;
   * `"handle"` names the handler itself. Omit to measure the whole lifecycle.
   */
  readonly stages?: readonly string[];
  /** Timer histogram bucket boundaries in milliseconds. */
  readonly boundaries?: readonly number[];
}
