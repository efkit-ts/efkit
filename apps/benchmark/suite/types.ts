export type Transport = "HTTP" | "WebSocket" | "gRPC" | "Messaging";
export type Stack = "Effex/uWS" | "Nest/Fastify" | "Nest/Express";
export type Profile = "Bare" | "Middleware" | "DI";
export type EventMix = "map" | "pattern";
export type EventBatch = { readonly count: number; readonly mix: EventMix };
/** DI-only batch (plan item 1.0): N singleton + M scoped tokens resolved per operation. */
export type DiBatch = { readonly singletons: number; readonly scoped: number };
export type Cell = {
  stack: Stack;
  transport: Transport;
  profile: Profile;
  /** Event-count batch (plan item 2): N declared events in one mix. */
  readonly events?: EventBatch;
  /** DI-only resolution batch (plan item 1.0): no handlers' hooks, no transport. */
  readonly di?: DiBatch;
};
export type Stage = "guard" | "validate" | "result";
export type Input = { value: string };
export type RecordBytes = { destination: string; value: Uint8Array };
export interface Application {
  port?: number;
  deliver?: (record: RecordBytes) => Promise<void>;
  close: () => Promise<void>;
}

export const dimensions = Object.freeze({
  stacks: Object.freeze(["Effex/uWS", "Nest/Fastify", "Nest/Express"] as readonly Stack[]),
  transports: Object.freeze(["HTTP", "WebSocket", "gRPC", "Messaging"] as readonly Transport[]),
  profiles: Object.freeze(["Bare", "Middleware", "DI"] as readonly Profile[]),
});
