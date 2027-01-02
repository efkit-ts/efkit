import type { MetricInstrument } from "../instruments/metric-instrument.js";

/** A handler's `@Metric` declarations, split once into whole-lifecycle and per-stage instruments. */
export class MetricPlan {
  readonly whole: MetricInstrument[] = [];
  readonly staged: MetricInstrument[] = [];
  /** Whether a staged instrument names a middleware stage, which needs the current stage name. */
  named = false;

  add(instrument: MetricInstrument): void {
    if (instrument.stages === undefined) {
      this.whole.push(instrument);
      return;
    }
    this.staged.push(instrument);
    for (const stage of instrument.stages) {
      this.named ||= stage !== "handle";
    }
  }
}
