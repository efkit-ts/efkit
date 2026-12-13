import type { Class, LazyGenerator, Provider, Token, TypedToken } from "@efkit/core/contracts";
import type { AdapterDefinition } from "@efkit/core/extension";
import type { EventActor } from "@efkit/events";
import type { Effect } from "effect";
import type { FeatureFlagAdapter } from "../contracts/abstracts/feature-flag-adapter.js";

/**
 * What an adapter evaluates a flag for: the CloudEvents attributes of the event, without `data`,
 * and the actor its stage authenticated.
 */
export interface FeatureSubject {
  /** Who the event acts for, when the stage that authenticates stored one. */
  readonly actor?: EventActor | undefined;
  readonly [attribute: string]: unknown;
}

/** A branch: the token of a singleton provider, a generator that reads what it needs, or an Effect. */
export type FeatureBranch =
  | Token<unknown>
  | LazyGenerator<unknown>
  | Effect.Effect<unknown, unknown, unknown>;

/** The value a branch resolves to: a token's value, a generator's result or an Effect's success. */
export type FeatureBranchValue<B> =
  B extends Class<infer Value>
    ? Value
    : B extends TypedToken<infer Value>
      ? Value
      : B extends LazyGenerator<infer Value>
        ? Value
        : B extends Effect.Effect<infer Value, unknown, unknown>
          ? Value
          : never;

/** A feature's branches by name; the names are the values an evaluation may select. */
export interface FeatureVariants {
  readonly [name: string]: FeatureBranch;
}

/** What `Feature.variant` takes: the branches by name and the one a failure or an unknown value selects. */
export interface FeatureOptions<V extends FeatureVariants = FeatureVariants> {
  readonly variants: V;
  readonly default: keyof V & string;
}

/** `UseFeatureFlags` options, as an object or as a generator that reads what it needs. */
export interface UseFeatureFlagsOptions {
  /** A `FeatureFlagAdapter` instance, or the definition an adapter function such as `launchDarkly` returns. */
  readonly adapter: FeatureFlagAdapter | AdapterDefinition<FeatureFlagAdapter>;
}

/** What one feature's registration builds. */
export interface FeaturePlan {
  /** The feature: the token `featureKey` resolves to the selected branch. */
  readonly token: TypedToken<unknown>;
  /** The flag key the adapter evaluates. */
  readonly key: string;
  /** The branch a failure or an unknown value selects. */
  readonly default: string;
  /** The token to read for each branch: the one the declaration names, or the one built from its generator or Effect. */
  readonly branches: ReadonlyMap<string, Token>;
  /** The providers of the branches declared as a generator or an Effect; a token names a provider of the application. */
  readonly built: readonly Provider[];
  /** The singleton that reads the adapter and every branch when the application starts. */
  readonly reader: Token<FeatureReader>;
}

/** Reads the adapter and the branches once and decides its feature per operation. */
interface FeatureReader {
  decide(subject: FeatureSubject): Effect.Effect<unknown>;
}

/** A flag as stored: its key and whether it is on, or the name of its branch. */
export interface FeatureFlagRow {
  readonly key: string;
  readonly value: boolean | string;
}

/** What `databaseFeatureFlags` reads the rows with: a value, a Promise, an Effect or a generator. */
export type FeatureFlagLoader = () =>
  | readonly FeatureFlagRow[]
  | PromiseLike<readonly FeatureFlagRow[]>
  | Effect.Effect<readonly FeatureFlagRow[], unknown, unknown>
  | Generator<unknown, readonly FeatureFlagRow[], unknown>
  | AsyncGenerator<unknown, readonly FeatureFlagRow[], unknown>;

/** `UseFeatures` options. */
export interface UseFeaturesOptions {
  /** The features this module registers, each declared by `Feature.enable` or `Feature.variant`. */
  readonly features: readonly TypedToken<unknown>[];
}
