import type { TypedToken } from "@efkit/core/contracts";
import { createToken } from "@efkit/core/extension";
import { Effect, Predicate } from "effect";
import type { BranchValue, FeatureBranch, FeatureVariants } from "../types/feature.js";
import { featureDeclarations } from "./feature-declarations.js";

const generator = Object.getPrototypeOf(function* () {});
const asyncGenerator = Object.getPrototypeOf(async function* () {});

/** A class or symbol token the application provides the branch under. */
function isToken(branch: unknown): boolean {
  return (
    Predicate.isSymbol(branch) ||
    (Predicate.isFunction(branch) &&
      Object.getPrototypeOf(branch) !== generator &&
      Object.getPrototypeOf(branch) !== asyncGenerator)
  );
}

function variant<V extends Readonly<Record<string, FeatureBranch<unknown>>>>(
  key: string,
  options: FeatureVariants<V>,
): TypedToken<{ [Name in keyof V]: BranchValue<V[Name]> }[keyof V]> {
  if (!Predicate.isString(key) || key === "") {
    throw new TypeError("Feature.variant requires a non-empty key");
  }
  const variants: unknown = options?.variants;
  if (typeof variants !== "object" || variants === null) {
    throw new TypeError("Feature.variant requires variants");
  }
  const entries = Object.entries(variants);
  if (entries.length === 0) {
    throw new TypeError("Feature.variant requires at least one variant");
  }
  for (const [name, branch] of entries) {
    if (name === "") {
      throw new TypeError("Feature.variant branch names must not be empty");
    }
    if (
      !isToken(branch) &&
      !(Predicate.isFunction(branch) && Object.getPrototypeOf(branch) === generator) &&
      !Effect.isEffect(branch)
    ) {
      throw new TypeError(
        `Feature.variant branch "${name}" must be a class or symbol token, a generator or an Effect`,
      );
    }
  }
  if (!Predicate.isString(options.default) || !Object.hasOwn(variants, options.default)) {
    throw new TypeError(`Feature.variant default must name one of the variants of "${key}"`);
  }
  // The token is named by its key, as the error messages of a missing provider show.
  const token = createToken(key) as TypedToken<never>;
  featureDeclarations(token, {
    key,
    variants: Object.freeze({ ...variants }) as FeatureVariants<V>["variants"],
    default: options.default,
  });
  return token;
}

export const Feature = {
  /**
   * Declares a switch. `Feature.variant` with the branches `true` and `false`, and `false` as the
   * default, so an adapter's `true` names the `true` branch.
   */
  enable<On extends FeatureBranch<unknown>, Off extends FeatureBranch<unknown>>(
    key: string,
    on: On,
    off: Off,
  ): TypedToken<BranchValue<On> | BranchValue<Off>> {
    return variant(key, { variants: { true: on, false: off }, default: "false" });
  },
  /**
   * Declares an experiment: the branch named by the adapter's value, else `default`.
   *
   * @example
   * const Checkout = Feature.variant("checkout.experiment", {
   *   variants: { control: CheckoutV1, pilot: Effect.succeed(new PilotCheckout()) },
   *   default: "control",
   * });
   */
  variant,
};
