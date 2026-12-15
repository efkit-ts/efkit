import { Effect } from "effect";
import { resources } from "./resources";

export function slowQuery() {
  return Effect.acquireRelease(
    Effect.sync(() => {
      resources.acquired++;
    }),
    () =>
      Effect.sync(() => {
        resources.released++;
      }),
  );
}
