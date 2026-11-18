import { createToken } from "@effex/core";
import type { EventMetadata } from "@effex/events";

export interface MiddlewareInvocation {
  readonly metadata: Pick<EventMetadata, "invocationId" | "timestamp">;
  completed: boolean;
  released: boolean;
}

export class MiddlewareProbe {
  static readonly invocation = createToken<MiddlewareInvocation>("benchmark/middleware-invocation");
  #before = 0;
  #after = 0;
  #released = 0;

  begin(metadata: MiddlewareInvocation["metadata"]): MiddlewareInvocation {
    if (
      !Object.isFrozen(metadata) ||
      !metadata.invocationId ||
      !Number.isFinite(metadata.timestamp)
    ) {
      throw new Error("Missing immutable invocation metadata");
    }
    this.#before++;
    return { metadata, completed: false, released: false };
  }

  after(invocation: MiddlewareInvocation | undefined): void {
    if (!invocation || invocation.completed || invocation.released) {
      throw new Error("Middleware invocation was not isolated");
    }
    invocation.completed = true;
    this.#after++;
  }

  release(invocation: MiddlewareInvocation): void {
    if (invocation.released) {
      throw new Error("Middleware resource was released twice");
    }
    invocation.released = true;
    this.#released++;
  }

  snapshot() {
    return {
      before: this.#before,
      after: this.#after,
      released: this.#released,
      active: this.#before - this.#released,
    };
  }
}
