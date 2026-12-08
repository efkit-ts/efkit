import type { Schema } from "effect";
import { applyDecorators } from "@efkit/core/extension";
import { UseMiddleware } from "@efkit/events";
import { Get } from "@efkit/http";
import { BasePayload } from "@efkit/schema";
import type { ResourceDefinition, ResourceOptions } from "../types/rest.js";
import { prepareRestPayloadOptions } from "../middleware/prepare-rest-payload-options.js";
import { RestPayloadMiddleware } from "../middleware/rest-payload.js";
import { isPredefinedQuery } from "./is-predefined-query.js";
import { resourcePath } from "./resource-path.js";
import { resourcePayload } from "./resource-payload.js";
import { resourceResponse } from "./resource-response.js";

export function Read(
  definition: ResourceDefinition,
  query?: Schema.Constraint,
  options: ResourceOptions = {},
) {
  const path = resourcePath(definition, false);
  return applyDecorators(
    Get(path.path),
    BasePayload(resourcePayload(path.schema, { query })),
    UseMiddleware(RestPayloadMiddleware, prepareRestPayloadOptions(path.schema, { query })),
    resourceResponse(definition.model, 200, {
      list: true,
      paged: query !== undefined && isPredefinedQuery(query),
      responses: options.responses,
    }),
  );
}
