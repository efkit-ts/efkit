import type { Dialog } from "@efkit/ui-ripple/dialog";
import { Effect } from "effect";

/** Asks two dialogs in turn from one Effect, each awaited with `yield*`: the second's answer is the result. */
export function askInTurn({ alert, confirm }: Pick<Dialog, "alert" | "confirm">): Promise<boolean> {
  return Effect.runPromise(
    Effect.gen(function* () {
      yield* alert("Two dialogs follow.");
      return yield* confirm("Continue?");
    }),
  );
}
