import type { Environment } from "@efkit/ui-platform";
import type { RouterHost } from "../types/router-host.js";

/**
 * The environment and router of the component being rendered. Each level of the tree runs its
 * component with its own environment and router, so hooks read the module they belong to.
 */
export class LitUiEnvironment {
  static #environment: Environment | undefined;
  static #routerHost: RouterHost | undefined;
  static #client:
    | { readonly environment: Environment; readonly routerHost: RouterHost }
    | undefined;
  static #current:
    | {
        readonly environment: () => Environment | undefined;
        readonly routerHost: () => RouterHost | undefined;
      }
    | undefined;

  static setCurrent(
    current:
      | {
          readonly environment: () => Environment | undefined;
          readonly routerHost: () => RouterHost | undefined;
        }
      | undefined,
  ): void {
    this.#current = current;
  }

  /** The current environment, or undefined outside a rendered component. */
  static get(): Environment | undefined {
    const active = this.#current?.environment();
    return active !== undefined ? active : this.#environment;
  }

  /** The router of the page being rendered. */
  static routerHost(): RouterHost | undefined {
    const active = this.#current?.routerHost();
    return active !== undefined ? active : this.#routerHost;
  }

  /** The mounted browser environment, used by LitElement updates before their level props arrive. */
  static client():
    | { readonly environment: Environment; readonly routerHost: RouterHost }
    | undefined {
    return this.#client;
  }

  static setClient(
    client: { readonly environment: Environment; readonly routerHost: RouterHost } | undefined,
  ): void {
    this.#client = client;
  }

  /** Runs `fn` with `environment` and `routerHost` current; restores the previous pair after. */
  static run<T>(environment: Environment | undefined, fn: () => T, routerHost?: RouterHost): T {
    const previousEnvironment = this.#environment;
    const previousRouter = this.#routerHost;
    this.#environment = environment;
    if (routerHost !== undefined) {
      this.#routerHost = routerHost;
    }
    try {
      return fn();
    } finally {
      this.#environment = previousEnvironment;
      this.#routerHost = previousRouter;
    }
  }
}
