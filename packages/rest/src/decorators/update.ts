import type { Schema } from "effect";
import { applyDecorators } from "@efkit/core/extension";
import { UseMiddleware } from "@efkit/events";
import { HttpMiddlewareId, HttpPayloadMiddleware, Put } from "@efkit/http";
import { BasePayload } from "@efkit/schema";
import type { ResourceDefinition, ResourceOptions } from "../types/rest.js";
import { resourceBody } from "./resource-body.js";
import { resourcePath } from "./resource-path.js";
import { resourcePayload } from "./resource-payload.js";
import { resourceResponse } from "./resource-response.js";

export function Update(
  definition: ResourceDefinition,
  body: Schema.Constraint,
  options: ResourceOptions = {},
) {
  const path = resourcePath(definition, true);
  const bodyOptions = { body: resourceBody(body) };
  const payload = resourcePayload(path.schema, {
    body: bodyOptions,
    responses: options.responses,
  });
  return applyDecorators(
    Put(path.path),
    BasePayload(payload.declaration),
    UseMiddleware(HttpPayloadMiddleware, bodyOptions, { id: HttpMiddlewareId.payload }),
    payload.middleware,
    resourceResponse(definition.model, 200, { responses: options.responses }),
  );
}
