import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Scope from "effect/Scope";
import type { ModuleClass, RuntimeServices, Token } from "../types/core.js";
import type { ContainerScopes, RuntimeState } from "./runtime-state.js";
import { ScopedProvider } from "../providers/scoped-provider.js";
import { runtimeResolution } from "./runtime-resolution.js";

const { contextForOwners, projectContext, rejectSyncRead, resolveProvider } = runtimeResolution;

export function createRuntimeServices(
  state: RuntimeState,
  scopes: ContainerScopes,
): RuntimeServices {
  let closing: Promise<void> | undefined;
  let closeEffect: Effect.Effect<void, unknown> | undefined;
  const close = () =>
    Effect.suspend(() => {
      if (!closeEffect) {
        state.closed = true;
        state.phase = "closed";
        state.views.invalidate();
        const active = [...state.pending.values()];
        const done = Deferred.makeUnsafe<void, unknown>();
        closeEffect = Deferred.await(done);
        return Effect.uninterruptible(
          Effect.gen(function* () {
            const exit = yield* Effect.exit(
              Effect.gen(function* () {
                for (const pending of active) {
                  yield* Deferred.await(pending);
                }
                yield* Scope.close(state.scope, Exit.void);
              }),
            );
            yield* Deferred.done(done, exit);
            return yield* exit;
          }),
        );
      }
      return closeEffect;
    });
  return {
    get: <T>(token: Token<T>): T => {
      const value: unknown = resolveProvider(state, scopes, token);
      return state.scoped.size !== 0 && state.scoped.has(token)
        ? rejectSyncRead(token, value as ScopedProvider)
        : (value as T);
    },
    getFor: <T>(owner: ModuleClass, token: Token<T>): T => {
      const value: unknown = resolveProvider(state, scopes, token, owner);
      return state.scoped.size !== 0 && state.scoped.has(token)
        ? rejectSyncRead(token, value as ScopedProvider)
        : (value as T);
    },
    close() {
      closing ??= Effect.runPromise(close());
      return closing;
    },
    closeEffect: close,
    contextFor(owner) {
      const cached = state.phase === "open" ? state.views.contexts.get(owner) : undefined;
      if (cached) {
        return cached;
      }
      const context = contextForOwners(state, new Set([owner]));
      if (state.phase === "open") {
        state.views.contexts.set(owner, context);
      }
      return context;
    },
    projectContext(owner, context) {
      return projectContext(state, new Set([owner]), context);
    },
  };
}
