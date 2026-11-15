import { Context, Effect, Exit, Layer, Scope } from "effect";
import { providerLayer } from "./effect-provider-layer.js";
import { createRuntimeSession } from "./effect-runtime-session.js";
import type {
  ModuleDefinition,
  ProviderPlan,
  RuntimeResources,
  RuntimeServices,
  Token,
} from "../types/core.js";

function buildProviders(
  providers: readonly ProviderPlan[],
  keys: ReadonlyMap<Token, Context.Key<never, unknown>>,
  session: ReturnType<typeof createRuntimeSession>,
  scope: Scope.Closeable,
) {
  return Effect.gen(function* () {
    let provided = yield* Effect.context<never>();
    let context = Context.empty();
    for (const plan of providers) {
      const key = keys.get(plan.provider.token);
      if (!key) return yield* Effect.die(new Error("Missing provider key"));
      const added = yield* Layer.buildWithScope(
        providerLayer(plan, key, keys, session.scopedContainer),
        scope,
      ).pipe(Effect.updateContext((_context: Context.Context<never>) => provided));
      const value = Context.get(added, key);
      context = Context.add(context, key, value);
      provided = Context.add(provided, key, value);
    }
    return context;
  });
}

export class EffectRuntimeResources implements RuntimeResources {
  open(definition: ModuleDefinition): Promise<RuntimeServices> {
    return Effect.runPromise(this.openEffect(definition));
  }

  openEffect(definition: ModuleDefinition): Effect.Effect<RuntimeServices, unknown> {
    return Effect.suspend(() => {
      const scope = Scope.makeUnsafe("sequential");
      const keys = new Map<Token, Context.Key<never, unknown>>();
      for (const [index, plan] of definition.providers.entries())
        keys.set(plan.provider.token, Context.Service<never, unknown>(`effex/provider/${index}`));
      const session = createRuntimeSession(definition, scope, keys);
      return buildProviders(definition.providers, keys, session, scope).pipe(
        Effect.map((context) => session.attach(context)),
        Effect.onExit((exit) => (Exit.isFailure(exit) ? Scope.close(scope, exit) : Effect.void)),
      );
    });
  }
}
