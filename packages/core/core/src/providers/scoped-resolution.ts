import type * as Layer from "effect/Layer";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as Scope from "effect/Scope";
import type { ModuleClass, ProviderPlan, Token } from "../types/core.js";
import type { Operation } from "../types/operation.js";
import type { ReadDependency } from "../types/read-dependency.js";
import { CurrentOperation } from "../services/current-operation.js";
import { ResolutionPath } from "../services/resolution-path.js";
import { acquireProvider } from "./acquire-provider.js";
import { disposeProvider } from "./dispose-provider.js";
import { ScopedProvider } from "./scoped-provider.js";
import { tokenName } from "./token-name.js";

type Project = (
  owners: ReadonlySet<ModuleClass> | undefined,
  context: Context.Context<never>,
) => Context.Context<never>;

/** Fails when the provider is already being resolved on this fiber, and records it otherwise. */
function guarded(
  token: Token,
  effect: Effect.Effect<unknown, unknown>,
): Effect.Effect<unknown, unknown> {
  return Effect.withFiber((fiber) => {
    const path = fiber.getRef(ResolutionPath);
    const cycle = path.includes(token);
    return Effect.provideService(
      cycle
        ? Effect.fail(
            // @effect-diagnostics-next-line globalErrorInEffectFailure:off
            new Error(
              `Provider cycle: ${[...path.slice(path.indexOf(token)), token].map(tokenName).join(" -> ")}`,
            ),
          )
        : effect,
      ResolutionPath,
      [...path, token],
    );
  });
}

/** Builds a transient value in the caller's scope, so its resources live as long as that scope. */
function transientEffect(
  plan: ProviderPlan,
  dependencies: Effect.Effect<unknown[], never>,
  disposable: boolean,
  build: (scope: Scope.Scope) => Effect.Effect<unknown, unknown>,
  acquire: (values: unknown[]) => Effect.Effect<unknown, unknown>,
): Effect.Effect<unknown, unknown> {
  return Effect.withFiber((fiber) => {
    const scope = Context.getOption(fiber.context, Scope.Scope);
    if (Option.isSome(scope)) {
      return build(scope.value);
    }
    return !disposable
      ? Effect.flatMap(dependencies, acquire)
      : Effect.fail(
          // @effect-diagnostics-next-line globalErrorInEffectFailure:off
          new Error(
            `${tokenName(plan.provider.token)} is a disposable transient provider; read it inside an Effect scope`,
          ),
        );
  });
}

/** Resolves a request value once per operation: concurrent readers share one acquisition. */
function shared(
  key: object,
  operation: Operation,
  build: (scope: Scope.Scope) => Effect.Effect<unknown, unknown>,
): Effect.Effect<unknown, unknown> {
  return Effect.suspend(() => {
    const existing = operation.cache.get(key);
    if (existing) {
      // An interrupted acquisition is not cached by the reader that outlived it: retry.
      return Effect.catchCause(Deferred.await(existing), (cause) =>
        Cause.hasInterruptsOnly(cause) && operation.cache.get(key) !== existing
          ? shared(key, operation, build)
          : Effect.failCause(cause),
      );
    }
    const deferred = Deferred.makeUnsafe<unknown, unknown>();
    operation.cache.set(key, deferred);
    return Effect.onExitPrimitive(build(operation.scope), (exit) => {
      if (Exit.isFailure(exit)) {
        operation.cache.delete(key);
      }
      Deferred.doneUnsafe(deferred, exit as Exit.Exit<unknown, unknown>);
    });
  });
}

/** The binding of a non-singleton provider: each read builds a value in the caller's fiber. */
export function createScopedProvider(
  plan: ProviderPlan,
  readDependency: ReadDependency,
  memo: Layer.MemoMap,
  managed: (id: string) => Token | undefined,
  project: Project,
): ScopedProvider {
  const disposable = "use" in plan.provider && plan.provider.dispose !== undefined;
  // Class dependencies are resolved per read; a scoped one is bound to the class lazily.
  const dependencies = Effect.sync(() =>
    plan.dependencies.map((token) => readDependency(token, plan.owners)),
  );
  const resolve = (token: Token) =>
    Effect.suspend(() => {
      const value = readDependency(token, plan.owners);
      return value instanceof ScopedProvider ? value.resolve : Effect.succeed(value);
    });
  const acquire = (deps: unknown[]) =>
    Effect.updateContext(
      acquireProvider(plan, deps, memo, { resolve, managed }) as Effect.Effect<unknown, unknown>,
      (context: Context.Context<never>) => project(plan.owners, context),
    );
  const build = (scope: Scope.Scope) =>
    Scope.provide(
      Effect.flatMap(dependencies, (deps) =>
        disposable
          ? Effect.acquireRelease(acquire(deps), (value) => disposeProvider(plan, value), {
              interruptible: true,
            })
          : acquire(deps),
      ),
      scope,
    );
  const transient = transientEffect(plan, dependencies, disposable, build, acquire);
  if (plan.lifetime === "transient") {
    return new ScopedProvider(
      plan.provider.token,
      "transient",
      guarded(plan.provider.token, transient),
    );
  }
  const name = tokenName(plan.provider.token);
  let scoped: ScopedProvider;
  const request = Effect.withFiber((fiber) => {
    const operation = fiber.getRef(CurrentOperation);
    return operation
      ? shared(scoped, operation, build)
      : Effect.fail(
          // @effect-diagnostics-next-line globalErrorInEffectFailure:off
          new Error(
            `${name} has request lifetime and needs an active operation; dispatch through EventBus or run the work with OperationScope.run`,
          ),
        );
  });
  scoped = new ScopedProvider(
    plan.provider.token,
    "request",
    guarded(plan.provider.token, request),
  );
  return scoped;
}
