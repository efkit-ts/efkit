import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";

export async function runEfkit<A>(program: Effect.Effect<void, unknown>, ready: Promise<A>) {
  const controller = new AbortController();
  const running = Effect.runPromiseExit(program, { signal: controller.signal });
  const close = async () => {
    controller.abort();
    const exit = await running;
    if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
      throw Cause.squash(exit.cause);
    }
  };
  try {
    const value = await Promise.race([
      ready,
      running.then((exit) => {
        if (Exit.isFailure(exit)) {
          throw Cause.squash(exit.cause);
        }
        throw new Error("Benchmark application exited before becoming ready");
      }),
    ]);
    return { value, close };
  } catch (error) {
    await close();
    throw error;
  }
}
