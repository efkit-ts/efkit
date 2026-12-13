import type { Provider, Token, TypedToken } from "@efkit/core/contracts";
import { createToken } from "@efkit/core/extension";
import { Context, Effect, Predicate } from "effect";
import type {
  FeatureBranch,
  FeatureBranchValue,
  FeatureOptions,
  FeatureVariants,
} from "../types/feature.js";
import { featurePlans } from "../runtime/feature-plans.js";

const generator = Object.getPrototypeOf(function* () {});
const asyncGenerator = Object.getPrototypeOf(async function* () {});

/** A class or symbol token the application provides the branch under. */
function isToken(branch: unknown): branch is Token {
  return (
    Predicate.isSymbol(branch) ||
    Context.isKey(branch) ||
    (Predicate.isFunction(branch) &&
      Object.getPrototypeOf(branch) !== generator &&
      Object.getPrototypeOf(branch) !== asyncGenerator)
  );
}

/** The provider that builds the branch a generator or an Effect declares. */
function build(key: string, name: string, branch: Exclude<FeatureBranch, Token>): Provider {
  const token = createToken(`feature/${key}/${name}`);
  return Effect.isEffect(branch)
    ? {
        token,
        *use() {
          return yield* branch;
        },
      }
    : { token, use: branch };
}

function variant<V extends FeatureVariants>(
  key: string,
  options: FeatureOptions<V>,
): TypedToken<FeatureBranchValue<V[keyof V]>> {
  if (!Predicate.isString(key) || key.trim() === "") {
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
  const built: Provider[] = [];
  const branches = new Map<string, Token>();
  for (const [name, branch] of entries) {
    if (name.trim() === "") {
      throw new TypeError("Feature.variant branch names must not be empty");
    }
    if (isToken(branch)) {
      branches.set(name, branch);
    } else if (Predicate.isFunction(branch) || Effect.isEffect(branch)) {
      const provider = build(key, name, branch as Exclude<FeatureBranch, Token>);
      built.push(provider);
      branches.set(name, provider.token);
    } else {
      throw new TypeError(
        `Feature.variant branch "${name}" must be a token, a generator or an Effect`,
      );
    }
  }
  if (!Predicate.isString(options.default) || !branches.has(options.default)) {
    throw new TypeError(`Feature.variant default must name one of the variants of "${key}"`);
  }
  const token = createToken(`feature:${key}`) as TypedToken<FeatureBranchValue<V[keyof V]>>;
  featurePlans(token, {
    token,
    key,
    default: options.default,
    branches,
    built,
    reader: createToken(`feature-decisions:${key}`),
  });
  return token;
}

export const Feature = {
  /**
   * Declares a flag that selects `on` when the adapter evaluates `true`. Any other value, and a
   * failure, selects `off`.
   */
  enable<On extends FeatureBranch, Off extends FeatureBranch>(
    key: string,
    on: On,
    off: Off,
  ): TypedToken<FeatureBranchValue<On> | FeatureBranchValue<Off>> {
    return variant(key, { variants: { true: on, false: off }, default: "false" });
  },
  /**
   * Declares a flag with named branches. An evaluation selects the branch of the value it
   * returns; a failure or a value no branch names selects `default`.
   *
   * @example
   * const Checkout = Feature.variant("checkout.experiment", {
   *   variants: { control: CheckoutV1, pilot: Effect.succeed(new PilotCheckout()) },
   *   default: "control",
   * });
   */
  variant,
};
