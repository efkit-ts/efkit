import type * as Clock from "effect/Clock";
import type * as Context from "effect/Context";
import type { MetricInstrument } from "../instruments/metric-instrument.js";
import type { MetricPlan } from "./metric-plan.js";

interface OpenStage {
  readonly name: string;
  readonly started: number;
  readonly measured: readonly (readonly [
    MetricInstrument,
    ReturnType<MetricInstrument["series"]>,
  ])[];
}

/** The measurements of one lifecycle execution of a handler with `@Metric` declarations. */
export class MetricRun {
  readonly #started: number;
  readonly #whole: ReturnType<MetricInstrument["series"]>[];
  #open: OpenStage | undefined;

  constructor(
    readonly plan: MetricPlan,
    readonly lifecycle: string,
    readonly context: Context.Context<never>,
    readonly clock: Clock.Clock,
  ) {
    this.#started = this.now();
    this.#whole = plan.whole.map((instrument) => {
      const series = instrument.series(lifecycle);
      instrument.begin(series, context);
      return series;
    });
  }

  now(): number {
    return Number(this.clock.currentTimeNanosUnsafe()) / 1_000_000;
  }

  /** Opens `stage`; `handle` opens provisionally after every before stage. */
  open(stage: string): void {
    const measured = this.plan.staged
      .filter((instrument) => instrument.stages!.has(stage))
      .map((instrument) => {
        const series = instrument.series(this.lifecycle, stage);
        instrument.begin(series, this.context);
        return [instrument, series] as const;
      });
    this.#open = measured.length === 0 ? undefined : { name: stage, started: this.now(), measured };
  }

  /** Drops a provisional `handle` stage because another before stage follows. */
  discardHandle(): void {
    const open = this.#open;
    if (open?.name !== "handle") {
      return;
    }
    this.#open = undefined;
    for (const [instrument, series] of open.measured) {
      instrument.discard(series, this.context);
    }
  }

  close(success: boolean): void {
    const open = this.#open;
    if (!open) {
      return;
    }
    this.#open = undefined;
    const elapsed = this.now() - open.started;
    for (const [instrument, series] of open.measured) {
      instrument.end(series, this.context, elapsed, success);
    }
  }

  finish(success: boolean): void {
    this.close(success);
    const elapsed = this.now() - this.#started;
    this.plan.whole.forEach((instrument, index) => {
      instrument.end(this.#whole[index]!, this.context, elapsed, success);
    });
  }
}
