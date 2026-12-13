import { createApplication } from "@efkit/app";
import { Effect } from "effect";

/** Boots `Root` as the application and lets it fail, as a mistake in its declarations should. */
export function booting(Root: new () => unknown): Promise<void> {
  return Effect.runPromise(createApplication(Root));
}
