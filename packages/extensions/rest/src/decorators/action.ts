import { applyDecorators } from "@efkit/core/extension";
import { On, UseMiddleware } from "@efkit/events";
import { BaseResponse } from "@efkit/schema";
import { Payload } from "@efkit/schema/http";
import * as Schema from "effect/Schema";
import type { ResourceDefinition } from "../schemas/resource.js";
import { RestResponseEnvelopeMiddleware } from "../middleware/envelope.js";
import { RestResponseMiddleware } from "../middleware/serialization.js";
import { bracketedQuery } from "../schemas/bracket-query.js";
import { listQueries } from "../schemas/list-queries.js";

export interface RestActionOptions {
  /** Leave response handling to the application. Payload validation still runs. */
  readonly response?: false;
}

const totalField = Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)));
const metadata = Schema.Struct({
  pageIndex: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
  pageSize: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
  total: totalField,
  orderBy: Schema.optionalKey(Schema.Record(Schema.String, Schema.Literals(["ASC", "DESC"]))),
});

interface Action extends RestActionOptions {
  readonly method: "GET" | "POST" | "PUT" | "DELETE";
  readonly collection?: boolean;
  readonly status: 200 | 201 | 204;
  readonly query?: Schema.Constraint;
  readonly body?: Schema.Constraint;
}

function route(resource: ResourceDefinition, collection: boolean) {
  const ancestors: ResourceDefinition[] = [];
  for (let parent = resource.parent; parent; parent = parent.parent) {
    ancestors.push(parent);
  }
  const fields: Record<string, Schema.Constraint> = {};
  const segment = (item: ResourceDefinition, name: string) => {
    const key = `${item.name}_id`;
    fields[key] = item.idSchema;
    return `/${name}/:${key}`;
  };
  const prefix = ancestors
    .toReversed()
    .map((ancestor) => segment(ancestor, ancestor.plural))
    .join("");
  return {
    path: prefix + (collection ? `/${resource.plural}` : segment(resource, resource.name)),
    model: Schema.Struct(fields),
  };
}

export function action(resource: ResourceDefinition, options: Action) {
  const { method, status, body, query } = options;
  const { path, model } = route(resource, options.collection === true);
  const predefined = query !== undefined && listQueries.has(query);
  const base = applyDecorators(
    On(`${method}:${path}`),
    Payload({
      path: model,
      ...(body === undefined ? {} : { body }),
      ...(query === undefined ? {} : { query: predefined ? bracketedQuery(query) : query }),
    }),
  );
  if (options.response === false) {
    return base;
  }
  if (status === 204) {
    return applyDecorators(
      base,
      BaseResponse({ status, model: Schema.Undefined }),
      UseMiddleware(RestResponseMiddleware, { status, model: Schema.Undefined }),
    );
  }
  const many = method === "GET" && options.collection;
  const data = many ? Schema.Array(resource.schema) : resource.schema;
  const result = Schema.Struct(many ? { data, total: totalField } : { data });
  const wire = Schema.Struct({
    data: Schema.toEncoded(data),
    ...(predefined ? { metadata: Schema.optionalKey(metadata) } : {}),
  });
  return applyDecorators(
    base,
    BaseResponse({ status, model: wire }),
    UseMiddleware(RestResponseMiddleware, { status, model: result }),
    UseMiddleware(RestResponseEnvelopeMiddleware, predefined),
  );
}
