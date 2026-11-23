import type { Cell, EventBatch, Transport } from "./types.js";
import { dimensions } from "./types.js";

/**
 * Event-count batch targets: the declared names and the client-facing target
 * for each transport. Patterns are static-head + param shapes, never
 * ambiguous with each other.
 */
function batchNames(batch: EventBatch, transport: Transport) {
  const mid = Math.floor(batch.count / 2);
  const name = (index: number) =>
    transport === "HTTP"
      ? batch.mix === "map"
        ? `/e${index}`
        : `/e${index}/:id`
      : transport === "gRPC"
        ? `M${index}`
        : batch.mix === "map"
          ? `e${index}`
          : `room${index}.{id}`;
  const key = (index: number) =>
    transport === "HTTP"
      ? batch.mix === "map"
        ? `/e${index}`
        : `/e${index}/42`
      : batch.mix === "map"
        ? `e${index}`
        : `room${index}.42`;
  return { mid, name, key };
}

const batchCounts = () =>
  (process.env.BENCH_EVENT_COUNTS ?? "1,32,512")
    .split(",")
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value > 0);

/** Batch cells (Bare profile): every transport × mix × count on all three
 *  stacks — N handlers is N handlers in every framework. */
const eventBatchCells: readonly Cell[] = batchCounts().flatMap((count) =>
  (["map", "pattern"] as const).flatMap((mix) =>
    dimensions.stacks.flatMap((stack) => {
      const batch = { count, mix };
      return [
        { stack, transport: "HTTP" as const, profile: "Bare" as const, events: batch },
        { stack, transport: "WebSocket" as const, profile: "Bare" as const, events: batch },
        { stack, transport: "gRPC" as const, profile: "Bare" as const, events: batch },
        { stack, transport: "Messaging" as const, profile: "Bare" as const, events: batch },
      ];
    }),
  ),
);

export const eventBatches = Object.freeze({ cells: eventBatchCells, names: batchNames });
