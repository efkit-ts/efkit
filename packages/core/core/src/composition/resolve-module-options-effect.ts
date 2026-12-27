import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import type { ModuleClass, ModuleGraph, ModuleUse, Token } from "../types/core.js";
import { classifyInput } from "../runtime/classify-input.js";
import { lazy } from "../runtime/lazy.js";
import { runFactory } from "../runtime/run-factory.js";
import { assertLazyModuleResult } from "./assert-lazy-module-result.js";
import { isConfiguredModule } from "./is-configured-module.js";
import { collectModuleOptions } from "./module-options.js";
import { snapshotModuleOptions } from "./snapshot-module-options.js";

/** A failed provider read inside an option generator; its error is the acquisition's own. */
class UnresolvedRead {
  constructor(readonly cause: unknown) {}
}

/** What bootstrap gives an option generator: the acquisition behind it and the owner's context. */
export interface OptionHost {
  /** Acquires a token an option generator read; the use names the owner and the configured module. */
  readonly ensure: (token: Token, use: ModuleUse) => Effect.Effect<unknown, unknown>;
  readonly managed: (id: string) => Token | undefined;
  projectContext(
    owners: ReadonlySet<ModuleClass> | undefined,
    context: Context.Context<never>,
  ): Context.Context<never>;
  /** Reports the configuration resolved so far and the modules whose configuration is incomplete. */
  publish?(
    configuration: ReadonlyMap<ModuleClass, readonly unknown[]>,
    pending: ReadonlySet<ModuleClass>,
  ): void;
}

/** Resolves one configured use at bootstrap: a value as it is, a generator in its owner's context. */
function resolveUse(use: ModuleUse, host: OptionHost): Effect.Effect<ModuleUse, unknown> {
  const { options, owner, module } = use;
  if (!isConfiguredModule(options)) {
    return Effect.succeed(Object.freeze({ ...use }));
  }
  const input = options.options;
  const known = lazy(input).known;
  if (known) {
    return Effect.succeed(Object.freeze({ ...use, options: snapshotModuleOptions(known.value) }));
  }
  const { run } = classifyInput(input, "options") as { run: Parameters<typeof runFactory>[0] };
  return Effect.flatMap(
    runFactory(run, {
      resolve: (token) =>
        Effect.mapError(host.ensure(token, use), (cause) => new UnresolvedRead(cause)),
      managed: host.managed,
      subject: module.name,
    }).pipe(
      Effect.updateContext((context: Context.Context<never>) =>
        host.projectContext(new Set([owner]), context),
      ),
      // A provider the generator read reports its own failure; only the generator's own error is wrapped.
      Effect.mapError((error) => {
        if (error instanceof UnresolvedRead) {
          return error.cause;
        }
        const message = `${owner.name} failed resolving configuration factory for ${module.name}`;
        return new Error(message, { cause: error });
      }),
    ),
    (result) =>
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      Effect.try({
        try: () => {
          assertLazyModuleResult(result, owner, module);
          return Object.freeze({ ...use, options: snapshotModuleOptions(result) });
        },
        catch: (error) => error,
      }),
  );
}

/**
 * Resolves configured uses in graph order, as one Effect step each. Before a generator runs, the
 * host learns what is resolved: a generator can read the configuration of a module whose every
 * registration is already resolved.
 */
export function resolveModuleOptionsEffect(
  graph: ModuleGraph,
  rootConfiguration: readonly unknown[],
  host: OptionHost,
  rootIsSnapshot = true,
): Effect.Effect<ReturnType<typeof collectModuleOptions>, unknown> {
  return Effect.suspend(() => {
    const pending = new Map<ModuleClass, number>();
    for (const use of graph.uses) {
      if (isConfiguredModule(use.options)) {
        pending.set(use.module, (pending.get(use.module) ?? 0) + 1);
      }
    }
    const unresolved = new Set(pending.keys());
    const resolved: ModuleUse[] = [];
    return Effect.map(
      Effect.forEach(graph.uses, (use) =>
        Effect.suspend(() => {
          if (isConfiguredModule(use.options) && !lazy(use.options.options).known && host.publish) {
            const configuration = collectModuleOptions(
              graph,
              [...resolved],
              rootConfiguration,
              rootIsSnapshot,
            ).configuration;
            host.publish(configuration, unresolved);
          }
          return Effect.map(resolveUse(use, host), (settled) => {
            resolved.push(settled);
            if (isConfiguredModule(use.options)) {
              const count = (pending.get(use.module) ?? 1) - 1;
              pending.set(use.module, count);
              if (count === 0) {
                unresolved.delete(use.module);
              }
            }
            return settled;
          });
        }),
      ),
      (uses) => collectModuleOptions(graph, uses, rootConfiguration, rootIsSnapshot),
    );
  });
}
