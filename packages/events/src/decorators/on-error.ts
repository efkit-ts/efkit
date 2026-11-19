import { applyDecorators, SetMetadata } from "@effex/core/extension";
import { On } from "./on.js";
import { eventMetadata } from "../metadata/metadata-keys.js";
import type { EventPredicate, HandlerClass } from "../types/events.js";

/** Bare @OnError is deliberately narrower than a module's unconditional fallback. */
export function OnError(
  filter?: EventPredicate,
  kind: "specific" | "category" = "category",
): (target: HandlerClass) => void {
  return applyDecorators(
    On({ filter: filter ?? ((input) => input instanceof Error) }),
    SetMetadata(eventMetadata.errorMatch, filter ? kind : "error"),
  );
}
