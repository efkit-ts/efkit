import * as Effect from "effect/Effect";
import type { Environment } from "../types/ui.js";

const isTagged = (error: unknown): error is { readonly _tag: string; readonly message: string } =>
  typeof error === "object" &&
  error !== null &&
  typeof (error as { _tag?: unknown })._tag === "string" &&
  typeof (error as { message?: unknown }).message === "string";

/**
 * The failure of a server function as its caller reads it. A tagged failure, such as a
 * `Data.TaggedError` the application declared, keeps its message; any other failure, such as a
 * defect or a library's error, is logged in the page's environment and answered generically.
 */
export async function publicFailure(environment: Environment, error: unknown): Promise<Error> {
  if (isTagged(error)) {
    return new Error(error.message);
  }
  await environment
    .run(() => Effect.logError("Server function failed", error))
    .catch(() => undefined);
  return new Error("Internal server error");
}
