import type { LevelHost } from "@efkit/ui-platform-lit/controllers";
import type { Environment } from "@efkit/ui-platform-lit/environment";
import { EfkitController } from "@efkit/ui-platform-lit/controllers";
import { Effect, Fiber, Stream, SubscriptionRef } from "effect";

/** Follows a `SubscriptionRef` through the page environment while the host is connected. */
export class SubscriptionRefController<A> extends EfkitController {
  #ref: SubscriptionRef.SubscriptionRef<A> | undefined;
  #environment: Environment | undefined;
  #configured = false;
  #connected = false;
  #stop: (() => void) | undefined;

  constructor(host: LevelHost, ref: SubscriptionRef.SubscriptionRef<A> | undefined) {
    super(host);
    this.#ref = ref;
  }

  get value(): A | undefined {
    if (this.#sync() && this.#connected) {
      this.#restart();
    }
    return this.#ref ? SubscriptionRef.getUnsafe(this.#ref) : undefined;
  }

  set ref(next: SubscriptionRef.SubscriptionRef<A> | undefined) {
    if (next === this.#ref) {
      return;
    }
    this.#ref = next;
    if (this.#connected) {
      this.#restart();
    }
  }

  hostConnected(): void {
    this.#connected = true;
    this.#sync();
    this.#restart();
  }

  hostDisconnected(): void {
    this.#connected = false;
    this.#stop?.();
    this.#stop = undefined;
  }

  hostUpdate(): void {
    if (this.#sync() && this.#connected) {
      this.#restart();
    }
  }

  #sync(): boolean {
    const environment = this.environment;
    if (this.#configured && environment === this.#environment) {
      return false;
    }
    this.#configured = true;
    this.#environment = environment;
    return true;
  }

  #restart(): void {
    this.#stop?.();
    this.#stop = undefined;
    if (!this.#connected || !this.#ref) {
      return;
    }
    const ref = this.#ref;
    const environment = this.#environment;
    const notify = () => {
      this.host.requestUpdate();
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
