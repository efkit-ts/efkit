import { Context } from "effect";

/** A stateful service a server function changes, one instance per application. */
export interface Counter {
  value: number;
  bump(delta: number): number;
  describe(): string;
}

export class CounterService extends Context.Service<CounterService, Counter>()(
  "test/CounterService",
) {}
