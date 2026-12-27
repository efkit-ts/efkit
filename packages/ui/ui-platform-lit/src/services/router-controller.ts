import type { Route, Router } from "@efkit/ui-platform/router";
import type { ReactiveController } from "lit";
import type { HookContext, HookHost } from "../types/hooks.js";
import type { RouterHost } from "../types/router-host.js";

/** Subscribes a component to the cells of the router of its page. */
export class RouterController implements ReactiveController {
  readonly #host: HookHost;
  readonly #context: HookContext;
  #routerHost: RouterHost | undefined;
  #unsubscribe: (() => void) | undefined;
  #connected = false;
  #configured = false;

  constructor(host: HookHost, context: HookContext) {
    this.#host = host;
    this.#context = context;
  }

  configure(): Router<Route> {
    const next = this.#context.getLevel().routerHost;
    if (!next) {
      throw new Error("useRouter reads the router of its page: render the component through Efkit");
    }
    if (!this.#configured || next !== this.#routerHost) {
      this.#configured = true;
      this.#unsubscribe?.();
      this.#unsubscribe = undefined;
      this.#routerHost = next;
      this.#subscribe();
    }
    return next.router;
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
    if (!this.#connected || this.#unsubscribe || !this.#routerHost) {
      return;
    }
    const routerHost = this.#routerHost;
    this.#unsubscribe = routerHost.cells.subscribe(() => {
      this.#host.requestUpdate();
    });
  }
}
