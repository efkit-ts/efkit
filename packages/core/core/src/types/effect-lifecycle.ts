import type * as Effect from "effect/Effect";

export interface EffectLifecycle<E = never, R = never, EC = never, RC = never> {
  readonly name: string;
  readonly config?:
    | Readonly<Record<string, unknown>>
    | Effect.Effect<Readonly<Record<string, unknown>>, EC, RC>;
  readonly init?: Effect.Effect<unknown, E, R>;
  readonly start?: Effect.Effect<unknown, E, R>;
  readonly ready?: Effect.Effect<unknown, E, R>;
  readonly stop?: Effect.Effect<unknown, never, R>;
  readonly drain?: Effect.Effect<unknown, never, R>;
}
