import type * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Metric from "effect/Metric";
import type { MetricOptions } from "../types/metric.js";
import { MetricKind } from "./metric-kind.js";

type Recorder = Metric.Metric<number, unknown> | Metric.Metric<Duration.Duration, unknown>;

/** One `@Metric` declaration of a handler: its Effect metrics per lifecycle and stage, created once. */
export class MetricInstrument {
  readonly stages: ReadonlySet<string> | undefined;
  readonly #series = new Map<string, Map<string | undefined, readonly Recorder[]>>();

  constructor(
    readonly kind: MetricKind,
    readonly options: MetricOptions,
    readonly handler: string,
  ) {
    this.stages = options.stages === undefined ? undefined : new Set(options.stages);
  }

  /** The recorders of one series: `[success, failure]`, or the in-flight gauge alone. */
  series(lifecycle: string, stage?: string): readonly Recorder[] {
    let stages = this.#series.get(lifecycle);
    if (!stages) {
      stages = new Map();
      this.#series.set(lifecycle, stages);
    }
    let series = stages.get(stage);
    if (!series) {
      series = this.#create(lifecycle, stage);
      stages.set(stage, series);
    }
    return series;
  }

  begin(series: readonly Recorder[], context: Context.Context<never>): void {
    if (this.kind === MetricKind.InFlight) {
      (series[0] as Metric.Metric<number, unknown>).modifyUnsafe(1, context);
    }
  }

  /** Undoes `begin` for a provisional stage that did not run. */
  discard(series: readonly Recorder[], context: Context.Context<never>): void {
    if (this.kind === MetricKind.InFlight) {
      (series[0] as Metric.Metric<number, unknown>).modifyUnsafe(-1, context);
    }
  }

  end(
    series: readonly Recorder[],
    context: Context.Context<never>,
    elapsed: number,
    success: boolean,
  ): void {
    if (this.kind === MetricKind.InFlight) {
      (series[0] as Metric.Metric<number, unknown>).modifyUnsafe(-1, context);
    } else if (this.kind === MetricKind.Counter) {
      (series[success ? 0 : 1] as Metric.Metric<number, unknown>).updateUnsafe(1, context);
    } else {
      (series[success ? 0 : 1] as Metric.Metric<Duration.Duration, unknown>).updateUnsafe(
        Duration.millis(elapsed),
        context,
      );
    }
  }

  #create(lifecycle: string, stage: string | undefined): readonly Recorder[] {
    const { name, description, boundaries } = this.options;
    const attributes = {
      ...this.options.attributes,
      handler: this.handler,
      lifecycle,
      ...(stage === undefined ? {} : { stage }),
    };
    if (this.kind === MetricKind.InFlight) {
      return [Metric.gauge(name, { description, attributes })];
    }
    return (["success", "failure"] as const).map((outcome) =>
      this.kind === MetricKind.Counter
        ? Metric.counter(name, {
            description,
            attributes: { ...attributes, outcome },
            incremental: true,
          })
        : Metric.timer(name, {
            description,
            attributes: { ...attributes, outcome },
            ...(boundaries === undefined ? {} : { boundaries }),
          }),
    );
  }
}
