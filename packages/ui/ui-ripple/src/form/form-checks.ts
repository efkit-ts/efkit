import type { Environment } from "@efkit/ui-platform-ripple/environment";
import type { FormCheckResult, FormChecks, FormSchema } from "@efkit/ui/form";
import { Effect } from "effect";

export type FormCheck = (value: unknown, values: unknown) => FormCheckResult;

function messageOf(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "string") {
    return error;
  }
  return String(error);
}

function inEnvironment(
  environment: Environment,
  check: FormCheck,
  value: unknown,
  values: unknown,
): Effect.Effect<ReadonlyArray<string>, never, never> {
  return Effect.callback<ReadonlyArray<string>, never>((resume) => {
    const controller = new AbortController();
    let finished = false;
    void environment
      .run(() => {
        try {
          return check(value, values);
        } catch (error) {
          return Promise.reject(error);
        }
      }, controller.signal)
      .then(
        (errors) => {
          if (!finished) {
            finished = true;
            resume(Effect.succeed(errors));
          }
        },
        (error: unknown) => {
          if (!finished) {
            finished = true;
            resume(Effect.succeed([messageOf(error)]));
          }
        },
      );
    return Effect.sync(() => {
      finished = true;
      controller.abort();
    });
  });
}

/** Copies the instance's latest checks into `target`, running them in the page environment. */
export function wrapChecks<S extends FormSchema>(
  target: Record<string, FormCheck>,
  checks: FormChecks<S> | undefined,
  environment: Environment | undefined,
): void {
  for (const key of Object.keys(target)) {
    delete target[key];
  }
  if (!checks) {
    return;
  }
  for (const [pointer, check] of Object.entries(checks)) {
    if (typeof check !== "function") {
      continue;
    }
    const fn = check as unknown as FormCheck;
    target[pointer] = environment
      ? (value, values) => inEnvironment(environment, fn, value, values)
      : fn;
  }
}
