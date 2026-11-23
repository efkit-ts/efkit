import { createToken } from "../extension.js";

/**
 * Shared documentation metadata. `Operation`-shaped descriptions are
 * transport-agnostic: OpenAPI/AsyncAPI generation reads them from
 * `@effex/schema`, CLI help reads them from `@effex/cli`, both write through
 * this core-hosted token so no transport depends on the schema package.
 */
export const documentation = Object.freeze({
  operation: createToken<{ readonly summary?: string } & Record<string, unknown>>(
    "documentation:operation",
  ),
});
