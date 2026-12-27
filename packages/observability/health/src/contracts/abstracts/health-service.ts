import type * as Effect from "effect/Effect";

export abstract class HealthService {
  abstract readonly name: string;
  abstract health(): boolean | PromiseLike<boolean> | Effect.Effect<boolean, unknown, unknown>;
}
