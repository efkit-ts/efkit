import { applyDecorators } from "@efkit/core/extension";
import { UseMiddleware } from "@efkit/events";
import { Delete, Get, HttpMiddlewareId, HttpPayloadMiddleware, Post, Put } from "@efkit/http";
import { BasePayload, BaseResponse } from "@efkit/schema";
import { Schema } from "effect";
import type { ResourceDefinition, ResourceOptions } from "../types/rest.js";
import type { CreateQueryPayload } from "./create-query-payload.js";
import { RestPayloadMiddleware } from "../middleware/rest-payload.js";
import { RestResponseMiddleware } from "../middleware/rest-response.js";
import { isPredefinedQuery } from "./is-predefined-query.js";
import { resourcePath } from "./resource-path.js";

type OperationKind = "create" | "readOne" | "read" | "update" | "delete";

export function resource(
  kind: OperationKind,
  definition: ResourceDefinition,
  options: ResourceOptions = {},
  query?: Schema.Constraint,
) {
  const many = kind === "read";
  const individual = kind === "readOne" || kind === "update" || kind === "delete";
  const route = resourcePath(definition, individual);
  const body =
    kind === "create" || kind === "update" ? (options.body ?? definition.model) : undefined;
  const bodyOptions = body ? { body } : undefined;
  const predefined = query !== undefined && isPredefinedQuery(query);
  const decodePath = Schema.decodeUnknownEffect(route.schema);
  const decodeQuery = query
    ? Schema.decodeUnknownEffect(
        Schema.fromURLSearchParams(
          Schema.toCodecStringTree(predefined ? Schema.toCodecArrayFromSingle(query) : query),
        ),
      )
    : undefined;
  const fields = predefined ? (query as ReturnType<typeof CreateQueryPayload>).fields : undefined;
  const wireQuery = fields
    ? Schema.Struct({
        filter: fields.filter.annotateKey({ style: "deepObject", explode: true }),
        page: fields.paging.annotateKey({ style: "deepObject", explode: true }),
        sort: fields.sort.annotateKey({ style: "form", explode: false }),
      })
    : query;
  const status = kind === "create" ? 201 : 200;
  const resultModel = Schema.Struct({
    status: Schema.Literal("ok"),
    data: many ? Schema.Array(definition.model) : definition.model,
    ...(many && predefined
      ? {
          metadata: Schema.optionalKey(
            Schema.Struct({
              pageIndex: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
              pageSize: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
              total: Schema.Natural,
            }),
          ),
        }
      : {}),
  });
  const business = Schema.Struct({
    status: Schema.Literal("error"),
    error: Schema.Struct({
      name: Schema.Literal("BusinessError"),
      code: Schema.String,
      details: Schema.optionalKey(Schema.String),
    }),
  });
  const routeDecorator =
    kind === "create" ? Post : kind === "update" ? Put : kind === "delete" ? Delete : Get;
  return applyDecorators(
    routeDecorator(route.path),
    BasePayload({
      path: route.schema,
      ...(body ? { body } : {}),
      ...(wireQuery ? { query: wireQuery } : {}),
    }),
    ...(bodyOptions
      ? [UseMiddleware(HttpPayloadMiddleware, bodyOptions, { id: HttpMiddlewareId.payload })]
      : []),
    UseMiddleware(
      RestPayloadMiddleware,
      {
        decodePath,
        ...(decodeQuery ? { decodeQuery } : {}),
        ...(bodyOptions ? { body: bodyOptions } : {}),
        list: predefined,
        responses: options.responses !== false,
      },
      bodyOptions ? { id: HttpMiddlewareId.payload, replace: true } : {},
    ),
    ...(options.responses === false
      ? []
      : [
          UseMiddleware(RestResponseMiddleware, {
            list: many,
            paged: predefined,
            status,
            encode: Schema.encodeUnknownEffect(resultModel),
          }),
          BaseResponse(status, resultModel),
          BaseResponse(422, business),
        ]),
  );
}
