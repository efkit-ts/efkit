import type { LazyGenerator, Provider, Token, TypedToken } from "@efkit/core/contracts";
import { invoke, serviceKey } from "@efkit/core";
import { createToken } from "@efkit/core/extension";
import { CurrentLifecycleContext } from "@efkit/core/runtime";
import { Context, Effect, Exit, Predicate } from "effect";
import type { FeatureBranch, FeatureDeclaration } from "../types/feature.js";
import { FeatureFlagAdapter } from "../contracts/abstracts/feature-flag-adapter.js";
import { subjectOf } from "./feature-subject.js";

const generator = Object.getPrototypeOf(function* () {});

/**
 * The branch a decision selects: a string, a number or a boolean names the branch of that value,
 * and anything else names the default.
 */
function branchOf(
  declaration: FeatureDeclaration,
  branches: ReadonlyMap<string, Token<unknown>>,
  value: unknown,
): Token<unknown> {
  const name =
    typeof value === "string" || typeof value === "number" || typeof value === "boolean"
      ? String(value)
      : declaration.default;
  return branches.get(name) ?? branches.get(declaration.default)!;
}

/**
 * The singleton of one branch. A token branch is the provider behind the token, a generator
 * branch is the factory, and an Effect branch yields the Effect.
 */
function branch(key: string, name: string, provides: FeatureBranch<unknown>): Provider {
  const token = createToken(`feature/branch:${key}:${name}`);
  if (Effect.isEffect(provides)) {
    return {
      token,
      *use() {
        return yield* provides;
      },
    };
  }
  if (Predicate.isFunction(provides) && Object.getPrototypeOf(provides) === generator) {
    return { token, use: provides as LazyGenerator<unknown> };
  }
  return {
    token,
    *use() {
      return yield* serviceKey(provides as Token<unknown>);
    },
  };
}

/**
 * The providers `UseFeatures` declares for one feature: a singleton per branch, the handoff that
 * reads the application's adapter at startup, and the feature, which is evaluated once per
 * operation.
 */
export function featureProviders(
  feature: TypedToken<unknown>,
  declaration: FeatureDeclaration,
): Provider[] {
  const { key } = declaration;
  const handoff = createToken<FeatureFlagAdapter>(`feature/handoff:${key}`);
  const branches = new Map<string, Token<unknown>>();
  const providers: Provider[] = [];
  for (const [name, provides] of Object.entries(declaration.variants)) {
    const provider = branch(key, name, provides);
    branches.set(name, provider.token);
    providers.push(provider);
  }
  providers.push(
    {
      token: handoff,
      *use() {
        return yield* serviceKey(FeatureFlagAdapter);
      },
    },
    {
      token: feature,
      lifetime: "request",
      *use() {
        const source = yield* serviceKey(handoff);
        // A bare reference is resolved as a token, so the running context is read from an Effect.
        const environment = yield* Effect.context<never>();
        const subject = subjectOf(Context.get(environment, CurrentLifecycleContext));
        const decision = yield* Effect.exit(
          invoke(() => source.evaluate(key, subject)) as Effect.Effect<unknown, unknown>,
        );
        return yield* serviceKey(
          branchOf(declaration, branches, Exit.isSuccess(decision) ? decision.value : undefined),
        );
      },
    },
  );
  return providers;
}
