import { SetMetadata } from "@effex/core/extension";
import { declarations } from "../metadata/declarations.js";
import type { HandlerClass } from "@effex/events";

/** Attach the CLI command description shown in help output. */
export function Doc(description: string): (target: HandlerClass) => void {
  if (typeof description !== "string" || description === "") {
    throw new TypeError("CLI doc must be a non-empty string");
  }
  return SetMetadata(declarations.doc, description);
}
