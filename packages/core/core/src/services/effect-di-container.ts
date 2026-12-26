import * as Effect from "effect/Effect";
import type { Provider, Token } from "../types/core.js";
import { DIContainer } from "../contracts/abstracts/di-container.js";

interface ContainerRuntime {
  register<T>(provider: Provider<T>): Effect.Effect<void, unknown>;
  resolve<T>(token: Token<T>): Effect.Effect<T, unknown>;
}

export class EffectDIContainer extends DIContainer {
  #runtime: ContainerRuntime | undefined;

  attach(runtime: ContainerRuntime): void {
    if (this.#runtime) {
      throw new Error("DI container is already initialized");
    }
    this.#runtime = runtime;
  }

  register<T>(provider: Provider<T>): Effect.Effect<void, unknown> {
    if (this.#runtime) {
      return this.#runtime.register(provider);
    }
    return Effect.suspend(() =>
      this.#runtime
        ? this.#runtime.register(provider)
        : // @effect-diagnostics-next-line globalErrorInEffectFailure:off
          Effect.fail(new Error("DI container is not initialized")),
    );
  }

  resolve<T>(token: Token<T>): Effect.Effect<T, unknown> {
    if (this.#runtime) {
      return this.#runtime.resolve(token);
    }
    return Effect.suspend(() =>
      this.#runtime
        ? this.#runtime.resolve(token)
        : // @effect-diagnostics-next-line globalErrorInEffectFailure:off
          Effect.fail(new Error("DI container is not initialized")),
    );
  }
}
