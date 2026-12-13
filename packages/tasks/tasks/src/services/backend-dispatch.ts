import type { Context } from "effect";
import { Effect } from "effect";
import type { TaskJob } from "../types/task-plan.js";

/**
 * Runs one backend job through the handler lifecycle, in the environment the worker started in. It resolves
 * only after the handler, the after stages and the scope finalizers finished, and throws an `Error` otherwise,
 * so the backend does not acknowledge a failed job.
 */
export async function dispatchToBackend(
  dispatch: (job: TaskJob) => Effect.Effect<void, unknown>,
  job: TaskJob,
  environment: Context.Context<never>,
): Promise<void> {
  try {
    await Effect.runPromise(Effect.provideContext(dispatch(job), environment));
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error), { cause: error });
  }
}
