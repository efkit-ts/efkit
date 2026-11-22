import { On } from "./on.js";
import { eventMetadata } from "../metadata/metadata-keys.js";
import { SetMetadata, applyDecorators } from "@effex/core/extension";
import type { HandlerClass } from "../types/events.js";

/** Default error handler: matches every reported failure. */
export function OnError(kind?: "category" | "specific"): (target: HandlerClass) => void;
export function OnError(name: string, kind?: "category" | "specific"): (
  target: HandlerClass,
) => void;
/**
 * Error handlers are ordinary string-routed events in the `error:` namespace.
 * The reporter derives the failed event's error name (`error`, `error:http.400`);
 * `@On("error:http.{status}")` patterns work like any other declaration.
 */
export function OnError(
  name?: string | "category" | "specific",
  kind: "category" | "specific" = "category",
): (target: HandlerClass) => void {
  const eventName = typeof name === "string" && name !== "category" && name !== "specific"
    ? `error:${name}`
    : "error";
  const matchKind =
    typeof name === "string" && name !== "category" && name !== "specific"
      ? kind
      : name === "specific"
        ? "specific"
        : "category";
  return applyDecorators(
    On(eventName),
    SetMetadata(eventMetadata.errorMatch, matchKind),
  );
}
