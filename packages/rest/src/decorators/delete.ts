import { applyDecorators } from "@efkit/core/extension";
import { Delete as HttpDelete } from "@efkit/http";
import { BasePayload } from "@efkit/schema";
import type { ResourceDefinition, ResourceOptions } from "../types/rest.js";
import { resourcePath } from "./resource-path.js";
import { resourcePayload } from "./resource-payload.js";
import { resourceResponse } from "./resource-response.js";

export function Delete(definition: ResourceDefinition, options: ResourceOptions = {}) {
  const path = resourcePath(definition, true);
  const payload = resourcePayload(path.schema, { responses: options.responses });
  return applyDecorators(
    HttpDelete(path.path),
    BasePayload(payload.declaration),
    payload.middleware,
    resourceResponse(definition.model, 200, { responses: options.responses }),
  );
}
