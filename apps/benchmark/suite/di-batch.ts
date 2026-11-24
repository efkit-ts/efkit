import type { Cell, DiBatch } from "./types.js";

/**
 * DI-only batch targets (plan item 1.0): one operation creates a scope,
 * resolves N registered singletons plus M scoped providers through the real
 * container surface, and disposes the scope. No handlers' hooks and no
 * transport run in these cells; the published matrix stays unchanged.
 */
const diMixes = () =>
  (process.env.BENCH_DI_MIXES ?? "128/0,0/32,128/32")
    .split(",")
    .map((value) => value.trim().split("/").map(Number))
    .flatMap((mix) =>
      mix.length === 2 && mix.every((count) => Number.isInteger(count) && count >= 0)
        ? [{ singletons: mix[0]!, scoped: mix[1]! } satisfies DiBatch]
        : [],
    );

/** DI-only cells run in-process (the messaging deliver arm) on both stacks.
 *  Nest's application context has no Fastify/Express distinction, so the
 *  faster Nest fixture carries the Nest number. */
const diCells: readonly Cell[] = diMixes().flatMap((di) => [
  { stack: "Effex/uWS" as const, transport: "Messaging" as const, profile: "DI" as const, di },
  { stack: "Nest/Fastify" as const, transport: "Messaging" as const, profile: "DI" as const, di },
]);

export const diBatches = Object.freeze({ cells: diCells });
