import type { Effect } from "effect";

export abstract class HealthService {
  abstract readonly name: string;
  abstract health(): boolean | PromiseLike<boolean> | Effect.Effect<boolean, unknown, unknown>;
}
