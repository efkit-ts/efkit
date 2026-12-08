import type { HttpPayloadOptions } from "@efkit/http";
import { applyDecorators } from "@efkit/core/extension";
import { On, UseMiddleware } from "@efkit/events";
import { Payload, Response } from "@efkit/schema/http";
import { Schema } from "effect";
import type { ResourceDefinition, RestActionOptions } from "../types/resource.js";
import { RestResponseEnvelopeMiddleware } from "../middleware/rest-response-envelope.js";
import { prepareListQuery } from "../query/prepare-list-query.js";

function resourceRoute(resource: ResourceDefinition, individual: boolean) {
  const fields: Record<string, Schema.Constraint> = {};
  const segments: string[] = [];
  const resources = new Set<ResourceDefinition>();
  const seen = new Set<string>();
  for (let current: ResourceDefinition | undefined = resource; current; current = current.parent) {
    const key = `${current.name}_id`;
    if (resources.has(current) || seen.has(key)) {
      throw new TypeError(`Conflicting resource path parameter "${key}"`);
    }
    resources.add(current);
    seen.add(key);
    if (current !== resource || individual) {
      fields[key] = current.idSchema;
      segments.push(`:${key}`);
    }
    segments.push(current === resource && individual ? current.name : current.plural);
  }
  return { route: `/${segments.reverse().join("/")}`, path: Schema.Struct(fields) };
}

const metadata = Schema.Struct({
  pageIndex: Schema.optionalKey(Schema.Int),
  pageSize: Schema.optionalKey(Schema.Int),
  total: Schema.optionalKey(Schema.Natural),
  orderBy: Schema.optionalKey(Schema.Record(Schema.String, Schema.Literals(["ASC", "DESC"]))),
});

export function restAction(
  method: "GET" | "POST" | "PUT" | "DELETE",
  resource: ResourceDefinition,
  individual: boolean,
  input: Pick<HttpPayloadOptions, "body" | "query">,
  action?: RestActionOptions,
) {
  const { route, path } = resourceRoute(resource, individual);
  const request = [On(`${method}:${route}`), Payload({ path, ...input })] as const;
  if (action?.response === false) {
    return applyDecorators(...request);
  }

  const many = method === "GET" && !individual;
  const status = method === "DELETE" ? 204 : method === "POST" ? 201 : 200;
  const listMetadata =
    many &&
    input.query !== undefined &&
    "prepare" in input.query &&
    input.query.prepare === prepareListQuery;
  const data =
    status === 204
      ? undefined
      : Schema.toCodecJson(many ? Schema.Array(resource.schema) : resource.schema);
  const result = !data
    ? Schema.Null
    : Schema.Struct({
        data: Schema.flip(data),
        ...(many && { total: Schema.optionalKey(Schema.Natural) }),
      });
  const model = !data
    ? Schema.Null
    : Schema.Struct({
        data: Schema.toEncoded(data),
        ...(listMetadata && { metadata: Schema.optionalKey(metadata) }),
      });
  return applyDecorators(
    ...request,
    Response(status, model, { result }),
    UseMiddleware(RestResponseEnvelopeMiddleware, { model, listMetadata }),
  );
}
