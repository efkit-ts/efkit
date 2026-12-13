import { Predicate } from "effect";
import type { FeatureDeclaration } from "../types/feature.js";

const declarations = new Map<symbol, FeatureDeclaration>();

/** Records what `Feature` declared for `token`, or reads the declaration recorded for it. */
export function featureDeclarations(
  token: unknown,
  declaration?: FeatureDeclaration,
): FeatureDeclaration | undefined {
  if (!Predicate.isSymbol(token)) {
    return undefined;
  }
  if (declaration) {
    declarations.set(token, declaration);
  }
  return declarations.get(token);
}
