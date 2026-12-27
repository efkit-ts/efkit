import type { Environment } from "@efkit/ui-platform-lit/environment";
import type { HookContext, HookHost } from "@efkit/ui-platform-lit/hooks";
import type { ReactiveController } from "lit";
import { Effect, Fiber, Stream, SubscriptionRef } from "effect";

/** Follows a `SubscriptionRef` through a Lit reactive controller, subscribing while connected. */
export class SubscriptionRefController<A> implements ReactiveController {
  readonly #host: HookHost;
  readonly #context: HookContext;
  #ref: SubscriptionRef.SubscriptionRef<A> | undefined;
  #environment: Environment | undefined;
  #configured = false;
  #connected = false;
  #stop: (() => void) | undefined;

  constructor(host: HookHost, context: HookContext) {
    this.#host = host;
    this.#context = context;
  }

  configure(ref: SubscriptionRef.SubscriptionRef<A> | undefined): A | undefined {
    const environment = this.#context.getLevel().environment;
    if (!this.#configured || ref !== this.#ref || environment !== this.#environment) {
      this.#configured = true;
      this.#stop?.();
      this.#stop = undefined;
      this.#ref = ref;
      this.#environment = environment;
      this.#start();
    }
    return ref ? SubscriptionRef.getUnsafe(ref) : undefined;
  }

  hostConnected(): void {
    this.#connected = true;
    this.#start();
  }

  hostDisconnected(): void {
    this.#connected = false;
    this.#stop?.();
    this.#stop = undefined;
  }

  #start(): void {
    if (!this.#connected || !this.#configured || !this.#ref || this.#stop) {
      return;
    }
    const ref = this.#ref;
    const environment = this.#environment;
    const notify = () => {
      this.#host.requestUpdate();
    };
    if (environment) {
      const controller = new AbortController();
      void environment
        .run(
          () => Stream.runForEach(SubscriptionRef.changes(ref), () => Effect.sync(notify)),
          controller.signal,
        )
        .catch(() => {});
      this.#stop = () => {
        controller.abort();
      };
      return;
    }
    const fiber = Effect.runFork(
      Stream.runForEach(SubscriptionRef.changes(ref), () => Effect.sync(notify)),
    );
    this.#stop = () => {
      Effect.runFork(Fiber.interrupt(fiber));
    };
  }
}
