import type { LevelHost } from "@efkit/ui-platform-lit/controllers";
import type { Store } from "@efkit/ui/store";
import { EfkitController } from "@efkit/ui-platform-lit/controllers";

/** Subscribes a component to an Efkit store while it is connected. */
export class StoreController<A> extends EfkitController {
  readonly #store: Store<A>;
  #unsubscribe: (() => void) | undefined;

  constructor(host: LevelHost, store: Store<A>) {
    super(host);
    this.#store = store;
  }

  get value(): A {
    return this.#store.get();
  }

  hostConnected(): void {
    this.#unsubscribe = this.#store.subscribe(() => {
      this.host.requestUpdate();
    });
  }

  hostDisconnected(): void {
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
  }
}
