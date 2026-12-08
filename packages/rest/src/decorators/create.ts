import type { Schema } from "effect";
import { applyDecorators } from "@efkit/core/extension";
import { UseMiddleware } from "@efkit/events";
import { HttpMiddlewareId, HttpPayloadMiddleware, Post } from "@efkit/http";
import { BasePayload } from "@efkit/schema";
import type { ResourceDefinition, ResourceOptions } from "../types/rest.js";
import { prepareRestPayloadOptions } from "../middleware/prepare-rest-payload-options.js";
import { RestPayloadMiddleware } from "../middleware/rest-payload.js";
import { resourceBody } from "./resource-body.js";
import { resourcePath } from "./resource-path.js";
import { resourcePayload } from "./resource-payload.js";
import { resourceResponse } from "./resource-response.js";

export function Create(
  definition: ResourceDefinition,
  body: Schema.Constraint,
  options: ResourceOptions = {},
) {
  const path = resourcePath(definition, false);
  const bodyOptions = { body: resourceBody(body) };
  return applyDecorators(
    Post(path.path),
    BasePayload(resourcePayload(path.schema, { body: bodyOptions })),
    UseMiddleware(HttpPayloadMiddleware, bodyOptions, { id: HttpMiddlewareId.payload }),
    UseMiddleware(
      RestPayloadMiddleware,
      prepareRestPayloadOptions(path.schema, { body: bodyOptions }),
      { id: HttpMiddlewareId.payload, replace: true },
    ),
    resourceResponse(definition.model, 201, { responses: options.responses }),
  );
}
