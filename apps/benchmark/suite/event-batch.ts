import type { Cell, EventBatch, EventMix } from "./types.js";
import { dimensions } from "./types.js";

/**
 * Event-count batch targets: the declared routes and the concrete request
 * path that reaches the middle route. Patterns are static-head + param shapes,
 * never ambiguous with each other.
 */
type Shape = readonly [(index: number) => string, (index: number) => string];

const shapes: Record<EventMix, Shape> = {
  map: [(index: number) => `/e${index}`, (index: number) => `/e${index}`],
  pattern: [(index: number) => `/e${index}/:id`, (index: number) => `/e${index}/42`],
};

function batchNames(batch: EventBatch) {
  const [name, key] = shapes[batch.mix];
  return { mid: Math.floor(batch.count / 2), name, key };
}

const batchCounts = () =>
  (process.env.BENCH_EVENT_COUNTS ?? "1,32,512")
    .split(",")
    .map(Number)
    .filter((value) => Number.isInteger(value) && value > 0);

/** Batch cells (Bare profile): every mix × count on every stack in both test sets. */
const eventBatchCells: readonly Cell[] = batchCounts().flatMap((count) =>
  (["map", "pattern"] as const).flatMap((mix) =>
    dimensions.sets.flatMap((set) =>
      set.stacks.map((stack) => ({
        stack,
        profile: "Bare" as const,
        events: { count, mix },
      })),
    ),
  ),
);

export const eventBatches = Object.freeze({ cells: eventBatchCells, names: batchNames });
