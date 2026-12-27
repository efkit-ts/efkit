import type { Route, Router } from "@efkit/ui-platform/router";
import type { RouterHost } from "../types/router-host.js";
import { EfkitController } from "./efkit-controller.js";

/** Follows the router of a component's page, subscribing while the host is connected. */
export class RouterController extends EfkitController {
  #routerHost: RouterHost | undefined;
  #unsubscribe: (() => void) | undefined;
  #connected = false;

  get router(): Router<Route> {
    const routerHost = this.routerHost;
    if (!routerHost) {
      throw new Error(
        "RouterController reads the router of its page: render the component through Efkit",
      );
    }
    this.#sync(routerHost);
    return routerHost.router;
  }

  hostConnected(): void {
    this.#connected = true;
    this.#sync(this.routerHost);
  }

  hostDisconnected(): void {
    this.#connected = false;
    this.#stop();
  }

  hostUpdate(): void {
    this.#sync(this.routerHost);
  }

  #sync(next: RouterHost | undefined): void {
    if (next === this.#routerHost) {
      if (this.#connected && next && !this.#unsubscribe) {
        this.#subscribe(next);
      }
      return;
    }
    this.#stop();
    this.#routerHost = next;
    if (this.#connected && next) {
      this.#subscribe(next);
    }
  }

  #subscribe(routerHost: RouterHost): void {
    this.#unsubscribe = routerHost.cells.subscribe(() => {
      this.host.requestUpdate();
    });
  }

  #stop(): void {
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
  }
}
