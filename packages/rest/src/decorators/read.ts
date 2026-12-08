import type { Schema } from "effect";
import { applyDecorators } from "@efkit/core/extension";
import { Get } from "@efkit/http";
import { BasePayload } from "@efkit/schema";
import type { ResourceDefinition, ResourceOptions } from "../types/rest.js";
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
  const payload = resourcePayload(path.schema, { query, responses: options.responses });
  return applyDecorators(
    Get(path.path),
    BasePayload(payload.declaration),
    payload.middleware,
    resourceResponse(definition.model, 200, {
      list: true,
      paged: query !== undefined && isPredefinedQuery(query),
      responses: options.responses,
    }),
  );
}
