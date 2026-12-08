import { applyDecorators } from "@efkit/core/extension";
import { UseMiddleware } from "@efkit/events";
import { Delete as HttpDelete } from "@efkit/http";
import { BasePayload } from "@efkit/schema";
import type { ResourceDefinition, ResourceOptions } from "../types/rest.js";
import { prepareRestPayloadOptions } from "../middleware/prepare-rest-payload-options.js";
import { RestPayloadMiddleware } from "../middleware/rest-payload.js";
import { resourcePath } from "./resource-path.js";
import { resourcePayload } from "./resource-payload.js";
import { resourceResponse } from "./resource-response.js";

export function Delete(definition: ResourceDefinition, options: ResourceOptions = {}) {
  const path = resourcePath(definition, true);
  return applyDecorators(
    HttpDelete(path.path),
    BasePayload(resourcePayload(path.schema, {})),
    UseMiddleware(RestPayloadMiddleware, prepareRestPayloadOptions(path.schema, {})),
    resourceResponse(definition.model, 200, { responses: options.responses }),
  );
}
