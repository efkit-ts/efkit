import type { Cell, EventBatch, EventMix, Transport } from "./types.js";
import { dimensions } from "./types.js";

/**
 * Event-count batch targets: the declared names and the client-facing target
 * for each transport. Patterns are static-head + param shapes, never
 * ambiguous with each other.
 */
type Shape = readonly [(index: number) => string, (index: number) => string];

const route = (index: number) => `/e${index}`;
const events = {
  map: [(index: number) => `e${index}`, (index: number) => `e${index}`],
  pattern: [(index: number) => `room${index}.{id}`, (index: number) => `room${index}.42`],
} satisfies Record<EventMix, Shape>;

/** The route each transport declares, and the concrete key that reaches it, per event mix. */
const shapes: Record<Transport, Record<EventMix, Shape>> = {
  HTTP: {
    map: [route, route],
    pattern: [(index: number) => `/e${index}/:id`, (index: number) => `/e${index}/42`],
  },
  Messaging: events,
  WebSocket: events,
  gRPC: {
    map: [(index: number) => `M${index}`, (index: number) => `e${index}`],
    pattern: [(index: number) => `M${index}`, (index: number) => `room${index}.42`],
  },
};

function batchNames(batch: EventBatch, transport: Transport) {
  const [name, key] = shapes[transport][batch.mix];
  return { mid: Math.floor(batch.count / 2), name, key };
}

const batchCounts = () =>
  (process.env.BENCH_EVENT_COUNTS ?? "1,32,512")
    .split(",")
    .map(Number)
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
