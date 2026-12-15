import type { DIContainer, OperationScope } from "@efkit/core/contracts";
import type { FactoryHost } from "@efkit/core/runtime";
import type { Context } from "effect";
import { Effect } from "effect";
import type { UiEnvironment, UiWork } from "../types/ui.js";
import { uiHost } from "./ui-host.js";
import { uiWork } from "./ui-work.js";

/** What a page or layout module's handler runs with: the Effect context and the container view. */
export interface UiModuleScope {
  readonly context: Context.Context<never>;
  readonly container: DIContainer;
}

/**
 * Where a component's Effects run. On the server it is one page or layout module's environment;
 * in the browser it is the Layer the client entry builds, with no container.
 */
export class UiPageEnvironment implements UiEnvironment {
  readonly #context: Context.Context<never>;
  readonly #host: FactoryHost | undefined;
  readonly #operations: OperationScope | undefined;

  private constructor(
    context: Context.Context<never>,
    host: FactoryHost | undefined,
    operations: OperationScope | undefined,
  ) {
    this.#context = context;
    this.#host = host;
    this.#operations = operations;
  }

  /** A page or layout module's environment: what its handler runs with. */
  static server(
    scope: UiModuleScope,
    operations: OperationScope,
    subject: string,
  ): UiPageEnvironment {
    return new UiPageEnvironment(scope.context, uiHost(scope.container, subject), operations);
  }

  /** The browser's environment: one built Layer, whose services are Effect keys. */
  static client(context: Context.Context<never>): UiPageEnvironment {
    return new UiPageEnvironment(context, undefined, undefined);
  }

  effect<A>(work: () => UiWork<A>): Effect.Effect<A, unknown, unknown> {
    return uiWork(work, this.#host);
  }

  run<A>(work: () => UiWork<A>, signal?: AbortSignal): Promise<A> {
    // A span, so a tracer such as the Effect devtools shows what a page runs: a query, a callback,
    // a stream, a server function, a `load()`. Without a tracer it records nothing.
    const effect = Effect.withSpan(
      Effect.scoped(this.effect(work)) as Effect.Effect<A, unknown>,
      "efkit.ui.run",
    );
    return Effect.runPromise(
      Effect.provideContext(
        this.#operations ? this.#operations.run(effect) : effect,
        this.#context,
      ),
      signal ? { signal } : undefined,
    );
  }
}
