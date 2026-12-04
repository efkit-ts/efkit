import type { Token } from "@efkit/core/contracts";
import { Effect } from "effect";
import type { ApplicationHost, ApplicationState } from "../types/application.js";
import type { ApplicationRuntime } from "./application-runtime.js";

export class PromiseApplicationHost implements ApplicationHost {
  #starting: Promise<void> | undefined;
  #stopping: Promise<void> | undefined;

  constructor(private readonly runtime: ApplicationRuntime) {}

  get state(): ApplicationState {
    return this.runtime.state;
  }

  get<T>(token: Token<T>): T {
    return this.runtime.get(token);
  }

  provide<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> {
    return this.runtime.provide(effect);
  }

  start(): Promise<void> {
    if (this.state === "stopping" || this.state === "stopped") {
      return Promise.reject(new Error("Application cannot be restarted"));
    }
    this.#starting ??= Effect.runPromise(this.runtime.startEffect());
    return this.#starting;
  }

  shutdown(): Promise<void> {
    this.#stopping ??= this.#shutdown();
    return this.#stopping;
  }

  async #shutdown(): Promise<void> {
    if (this.state === "starting") {
      await this.#starting;
    }
    await Effect.runPromise(this.runtime.shutdownEffect());
  }
}
