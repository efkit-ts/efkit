import { SetMetadata } from "@efkit/core/extension";
import type { HandlerClass } from "../types/events.js";
import { eventMetadata } from "../metadata/metadata-keys.js";

/** Error matcher metadata: a plain predicate over the reported failure. */
export interface ErrorMatch {
  matches: (input: unknown) => boolean;
}

/** Effect failures are values: tagged objects carry `_tag` as their identity. */
function isTagged(input: unknown): input is { readonly _tag: string } {
  return (
    input !== null &&
    typeof input === "object" &&
    typeof (input as { readonly _tag?: unknown })._tag === "string"
  );
}

/**
 * Declare an error handler for one error class: `OnError(SomeError)` matches
 * `input instanceof SomeError` and failures tagged with the class name
 * (`_tag === "SomeError"` — Effect's identity for `Data.TaggedError` and
 * plain tagged failures). Register it in `errorHandlers`: the order of that
 * array, left to right, decides which handler runs first; a module without a
 * match falls back to the root module's list.
 */
export function OnError(
  match: abstract new (...args: never[]) => Error,
): (target: HandlerClass) => void {
  return SetMetadata(eventMetadata.errorMatch, {
    matches: (input: unknown) =>
      input instanceof match || (isTagged(input) && input._tag === match.name),
  } satisfies ErrorMatch);
}
