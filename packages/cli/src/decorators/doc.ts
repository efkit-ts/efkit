import type { HandlerClass } from "@effex/events";
import { documentation } from "@effex/core";
import { metadata } from "@effex/core/extension";

/**
 * Attach the CLI command description shown in help output. Documentation is
 * `Operation`-shaped and core-hosted (shared with OpenAPI/AsyncAPI via the
 * schema package); this is the CLI-facing shorthand over the same metadata.
 */
export function Doc(description: string): (target: HandlerClass) => void {
  if (typeof description !== "string" || description === "") {
    throw new TypeError("CLI doc must be a non-empty string");
  }
  return (target: HandlerClass): void => {
    if (metadata.get(documentation.operation, target)?.summary !== undefined) {
      throw new Error(`${target.name} already has a description`);
    }
    metadata.set(documentation.operation, target, { summary: description });
  };
}
