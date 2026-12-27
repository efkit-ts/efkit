import type { Answered, Environment, Work } from "@efkit/ui-platform";
import type { Context } from "effect";
import type { ReactiveController } from "lit";
import { runAnswered } from "@efkit/ui-platform";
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

  /** Wraps a server function as a callable that resolves the host environment when called. */
  serverAction<Arguments extends readonly unknown[], Result>(
    fn: (...args: Arguments) => Work<Result> | PromiseLike<Result>,
  ): (...args: Arguments) => Promise<Answered<Result>> {
    return (...args) =>
      runAnswered(this.requireEnvironment(), () => fn(...args) as Work<Result>) as Promise<
        Answered<Result>
      >;
  }

  /** Wraps local Effect work as a callable that resolves the host environment when called. */
  effectCallback<Arguments extends readonly unknown[], Result>(
    fn: (...args: Arguments) => Work<Result>,
  ): (...args: Arguments) => Promise<Answered<Result>> {
    return (...args) =>
      runAnswered(this.requireEnvironment(), () => fn(...args)) as Promise<Answered<Result>>;
  }

  protected requireEnvironment(): Environment {
    const environment = this.environment;
    if (!environment) {
      throw new Error(
        "Efkit Lit controllers read the environment of their page's module: render the component through Efkit",
      );
    }
    return environment;
  }

  hostConnected(): void {}
}
