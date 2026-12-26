export type Runtime = "node" | "bun";
export type TestSetId = "node" | "bun";
export type Stack = "Efkit/uWS" | "Nest/Fastify" | "Efkit/Bun" | "Hono/Bun";
export type Profile = "Bare" | "Middleware";
export type EventMix = "map" | "pattern";
export type EventBatch = { readonly count: number; readonly mix: EventMix };
export type Cell = {
  stack: Stack;
  profile: Profile;
  /** Event-count batch: N declared HTTP routes in one mix. */
  readonly events?: EventBatch;
};
export type Stage = "guard" | "validate" | "result";
export type TestSet = {
  readonly id: TestSetId;
  readonly runtime: Runtime;
  readonly title: string;
  readonly stacks: readonly [Stack, Stack];
};
export interface Application {
  port: number;
  close: () => Promise<void>;
}

export const dimensions = Object.freeze({
  sets: Object.freeze([
    Object.freeze({
      id: "node",
      runtime: "node",
      title: "Efkit/uWS vs. NestJS/Fastify",
      stacks: Object.freeze(["Efkit/uWS", "Nest/Fastify"] as [Stack, Stack]),
    }),
    Object.freeze({
      id: "bun",
      runtime: "bun",
      title: "Efkit vs. Hono",
      stacks: Object.freeze(["Efkit/Bun", "Hono/Bun"] as [Stack, Stack]),
    }),
  ] satisfies readonly TestSet[]),
  stacks: Object.freeze(["Efkit/uWS", "Nest/Fastify", "Efkit/Bun", "Hono/Bun"] as Stack[]),
  profiles: Object.freeze(["Bare", "Middleware"] as Profile[]),
});
