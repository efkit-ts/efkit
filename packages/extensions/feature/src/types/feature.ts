import type { Class, LazyGenerator, TypedToken } from "@efkit/core/contracts";
import type { EventActor } from "@efkit/events";
import type { Effect } from "effect";

/**
 * What a decision is made for: the event's CloudEvents attributes, its extension attributes and
 * its `actor`.
 */
export type FeatureSubject = Readonly<
  Record<string, string | number | boolean | null | undefined | EventActor>
>;

/** What a branch provides: a class or symbol token, a generator that reads what it needs, or an Effect. */
export type FeatureBranch<T> =
  | Class<T>
  | TypedToken<T>
  | LazyGenerator<T>
  | Effect.Effect<T, unknown, unknown>;

/** The value a branch provides. */
export type BranchValue<B> =
  B extends Class<infer Value>
    ? Value
    : B extends TypedToken<infer Value>
      ? Value
      : B extends LazyGenerator<infer Value>
        ? Value
        : B extends Effect.Effect<infer Value, unknown, unknown>
          ? Value
          : never;

type Branches = Readonly<Record<string, FeatureBranch<unknown>>>;

/** A feature's branches by name. The names are the values a decision may select. */
export interface FeatureVariants<V extends Branches> {
  readonly variants: V;
  /** The branch a failure, or a value no branch names, selects. */
  readonly default: keyof V & string;
}

/** What `Feature` recorded for the token it created. */
export interface FeatureDeclaration extends FeatureVariants<Branches> {
  /** The key the adapter evaluates. */
  readonly key: string;
}
