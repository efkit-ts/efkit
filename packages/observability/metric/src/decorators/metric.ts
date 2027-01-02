import type { HandlerClass } from "@efkit/events";
import { UseMiddleware } from "@efkit/events";
import type { MetricOptions } from "../types/metric.js";
import { MetricInstrument } from "../instruments/metric-instrument.js";
import { MetricKind } from "../instruments/metric-kind.js";
import { MetricMiddleware } from "../middleware/metric-middleware.js";
import { MetricPlan } from "../planning/metric-plan.js";

const reserved = new Set(["handler", "lifecycle", "outcome", "stage", "time_unit"]);
const kinds = new Set<unknown>(Object.values(MetricKind));
const plans = new WeakMap<HandlerClass, MetricPlan>();

function validate(kind: MetricKind, options: MetricOptions): MetricOptions {
  if (!kinds.has(kind)) {
    throw new TypeError(`Unknown metric kind: ${String(kind)}`);
  }
  if (!options || typeof options.name !== "string" || !options.name.trim()) {
    throw new TypeError("@Metric requires a metric name");
  }
  if (options.description !== undefined && typeof options.description !== "string") {
    throw new TypeError(`Metric ${options.name} description must be a string`);
  }
  for (const [key, value] of Object.entries(options.attributes ?? {})) {
    if (reserved.has(key) || typeof value !== "string") {
      throw new TypeError(`Metric ${options.name} attribute ${key} is reserved or not a string`);
    }
  }
  const stages = options.stages;
  if (
    stages !== undefined &&
    (!Array.isArray(stages) ||
      stages.length === 0 ||
      stages.some((stage) => typeof stage !== "string" || !stage.trim()) ||
      new Set(stages).size !== stages.length)
  ) {
    throw new TypeError(`Metric ${options.name} stages must be unique nonempty stage names`);
  }
  const boundaries = options.boundaries;
  if (
    boundaries !== undefined &&
    (kind !== MetricKind.Timer ||
      !Array.isArray(boundaries) ||
      boundaries.some(
        (boundary, index) =>
          !Number.isFinite(boundary) || boundary <= (boundaries[index - 1] ?? -Infinity),
      ))
  ) {
    throw new TypeError(
      `Metric ${options.name} boundaries need a Timer and ascending finite numbers`,
    );
  }
  return Object.freeze({
    ...options,
    ...(options.attributes === undefined
      ? {}
      : { attributes: Object.freeze({ ...options.attributes }) }),
    ...(stages === undefined ? {} : { stages: Object.freeze([...stages]) }),
    ...(boundaries === undefined ? {} : { boundaries: Object.freeze([...boundaries]) }),
  });
}

/**
 * Records a metric for every execution of the decorated handler, in whichever lifecycle it runs.
 * Repeat it to record several metrics; each declaration creates its Effect metrics once.
 */
export function Metric(kind: MetricKind, options: MetricOptions) {
  const declared = validate(kind, options);
  return (target: HandlerClass): void => {
    let plan = plans.get(target);
    if (!plan) {
      plan = new MetricPlan();
      UseMiddleware(MetricMiddleware, plan)(target);
      plans.set(target, plan);
    }
    plan.add(new MetricInstrument(kind, declared, target.name));
  };
}
