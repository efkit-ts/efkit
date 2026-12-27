import type { Environment } from "@efkit/ui-platform";
import type { Context } from "effect";
import type { ReactiveController } from "lit";
import type { LevelHost } from "../types/level.js";
import type { RouterHost } from "../types/router-host.js";
import { environmentOf } from "./environment-of.js";
import { LitUiEnvironment } from "./lit-environment.js";

/** Base for Efkit Lit controllers: registers with the host and resolves Effect services lazily. */
export abstract class EfkitController implements ReactiveController {
  readonly #host: LevelHost;

  constructor(host: LevelHost) {
    this.#host = host;
    host.addController(this);
  }

  protected get host(): LevelHost {
    return this.#host;
  }

  protected get environment(): Environment | undefined {
    return environmentOf(this.#host);
  }

  protected get routerHost(): RouterHost | undefined {
    return LitUiEnvironment.client()?.routerHost ?? this.#host.__efkitLevel?.routerHost;
  }

  protected resolve<I, S>(token: Context.Key<I, S>): S | undefined {
    return this.environment?.resolve(token);
  }

  hostConnected(): void {}
}
