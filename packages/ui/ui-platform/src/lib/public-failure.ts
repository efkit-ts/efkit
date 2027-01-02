import * as Effect from "effect/Effect";
import * as HttpServerRespondable from "effect/http/HttpServerRespondable";
import type { Environment } from "../types/ui.js";

const isTagged = (error: unknown): error is { readonly _tag: string; readonly message: string } =>
  typeof error === "object" &&
  error !== null &&
  typeof (error as { _tag?: unknown })._tag === "string" &&
  typeof (error as { message?: unknown }).message === "string";

/** The error status a `Respondable` failure answers with; any other failure is a 500. */
async function statusOf(environment: Environment, error: object): Promise<number> {
  if (!HttpServerRespondable.isRespondable(error)) {
    return 500;
  }
  const status = await environment
    .run(() => HttpServerRespondable.toResponse(error))
    .then(
      (response) => response.status,
      () => 500,
    );
  return status >= 400 && status <= 599 ? status : 500;
}

/**
 * The failure of a server function as its caller reads it, with the status it is answered with. A
 * tagged failure, such as a `Data.TaggedError` the application declared, keeps its message and,
 * when it is `Respondable`, the error status of its response; any other failure, such as a defect
 * or a library's error, is logged in the page's environment and answered generically with 500.
 */
export async function publicFailure(
  environment: Environment,
  error: unknown,
): Promise<Error & { readonly status: number }> {
  if (isTagged(error)) {
    return Object.assign(new Error(error.message), { status: await statusOf(environment, error) });
  }
  await environment
    .run(() => Effect.logError("Server function failed", error))
    .catch(() => undefined);
  return Object.assign(new Error("Internal server error"), { status: 500 });
}
