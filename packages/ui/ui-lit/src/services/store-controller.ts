import type { HookHost } from "@efkit/ui-platform-lit/hooks";
import type { Store } from "@efkit/ui/store";
import type { ReactiveController } from "lit";

/** Subscribes a component host to an Efkit store and asks Lit to update when it changes. */
export class StoreController<A> implements ReactiveController {
  readonly #host: HookHost;
  #store: Store<A> | undefined;
  #connected = false;
  #unsubscribe: (() => void) | undefined;

  constructor(host: HookHost) {
    this.#host = host;
  }

  configure(store: Store<A>): A {
    if (store !== this.#store) {
      this.#unsubscribe?.();
      this.#unsubscribe = undefined;
      this.#store = store;
      this.#subscribe();
    }
    return store.get();
  }

  hostConnected(): void {
    this.#connected = true;
    this.#subscribe();
  }

  hostDisconnected(): void {
    this.#connected = false;
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
  }

  #subscribe(): void {
    if (!this.#connected || this.#unsubscribe || !this.#store) {
      return;
    }
    this.#unsubscribe = this.#store.subscribe(() => {
      this.#host.requestUpdate();
    });
  }
}
