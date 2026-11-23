import type { Cell, EventBatch, Transport } from "./types.js";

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

/** Effex-only cells (Bare profile): every transport × mix × count, plus the
 *  HTTP composed-router variant of each HTTP batch. */
const eventBatchCells: readonly Cell[] = batchCounts().flatMap((count) =>
  (["map", "pattern"] as const).flatMap((mix) => {
    const batch = { count, mix };
    return [
      { stack: "Effex/uWS", transport: "HTTP", profile: "Bare", events: batch },
      { stack: "Effex/uWS", transport: "WebSocket", profile: "Bare", events: batch },
      { stack: "Effex/uWS", transport: "gRPC", profile: "Bare", events: batch },
      { stack: "Effex/uWS", transport: "Messaging", profile: "Bare", events: batch },
    ];
  }),
);

export const eventBatches = Object.freeze({ cells: eventBatchCells, names: batchNames });
