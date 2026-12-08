import type { HttpPayloadOptions, HttpUse, RegisteredHttpRoute } from "@efkit/http";
import type { Schema } from "effect";
import { documentation } from "@efkit/core";
import { HttpModule, registeredRoutes } from "@efkit/http";
import { schemaMetadata, toJsonSchemas } from "@efkit/schema";
import { JsonSchema, Predicate, Schema as S } from "effect";
import type { SchemaGenerator } from "../types/generator.js";

interface RouteSchemas {
  readonly route: RegisteredHttpRoute;
  readonly payload: HttpPayloadOptions | undefined;
  readonly parameters: Readonly<Partial<Record<"path" | "query" | "header", number>>>;
  readonly body: number | undefined;
  readonly responses: readonly { readonly status: number; readonly index?: number }[];
}

function parameters(
  schema: JsonSchema.JsonSchema,
  location: "path" | "query" | "header",
  definitions: JsonSchema.Definitions,
  bracketed: boolean,
) {
  const ref = schema["$ref"];
  const resolved =
    typeof ref === "string" && ref.startsWith("#/components/schemas/")
      ? definitions[
          decodeURIComponent(ref.slice("#/components/schemas/".length))
            .replaceAll("~1", "/")
            .replaceAll("~0", "~")
        ]
      : schema;
  const properties = resolved?.["properties"];
  if (!Predicate.isObject(properties)) {
    return [];
  }
  const required = Array.isArray(resolved?.["required"]) ? resolved["required"] : [];
  return Object.entries(properties).map(([name, value]) => ({
    name,
    in: location,
    required: location === "path" || required.includes(name),
    ...(location === "query" &&
    bracketed &&
    Predicate.isObject(value) &&
    (value["type"] === "object" || "$ref" in value)
      ? { style: "deepObject", explode: true }
      : {}),
    schema: value,
  }));
}

export const httpOpenApiGenerator: SchemaGenerator = {
  type: "openapi",
  generate(graph, owner) {
    const uses = graph.uses.filter(
      (use): use is HttpUse => use.module === HttpModule && !use.deferred,
    );
    const routes = registeredRoutes(uses, graph.metadata).filter(
      (route) => !owner || route.owner === owner,
    );
    if (routes.length === 0) {
      return [];
    }
    const schemas: Schema.Constraint[] = [];
    const add = (schema: Schema.Constraint) => schemas.push(schema) - 1;
    const plans: RouteSchemas[] = routes.map((route) => {
      const payload =
        HttpModule.getPayload(route.handler, graph.metadata) ??
        (graph.metadata.get(schemaMetadata.payload, route.handler) as
          | HttpPayloadOptions
          | undefined);
      const fields: Partial<Record<"path" | "query" | "header", number>> = {};
      for (const key of ["path", "query", "header"] as const) {
        const declaration = payload?.[key];
        const schema = declaration && ("model" in declaration ? declaration.model : declaration);
        if (schema) {
          fields[key] = add(schema);
        }
      }
      const body = payload?.body;
      const bodyModel = body === undefined ? undefined : "model" in body ? body.model : body;
      return {
        route,
        payload,
        parameters: fields,
        body: bodyModel === undefined ? undefined : add(bodyModel),
        responses: (graph.metadata.get(schemaMetadata.responses, route.handler) ?? []).flatMap(
          ({ status, model }) => {
            if (status === undefined) {
              return [];
            }
            if (!S.isSchema(model)) {
              throw new TypeError(`${route.handler.name} HTTP response must be an Effect schema`);
            }
            return [status === 204 ? { status } : { status, index: add(model) }];
          },
        ),
      };
    });
    const [first, ...rest] = schemas;
    const converted = first
      ? JsonSchema.toMultiDocumentOpenApi3_1(toJsonSchemas([first, ...rest]))
      : { schemas: [], definitions: {} };
    const paths: Record<string, Record<string, unknown>> = {};
    for (const plan of plans) {
      const { route, payload } = plan;
      const operation = graph.metadata.get(documentation.operation, route.handler);
      const params = (["path", "query", "header"] as const).flatMap((key) => {
        const index = plan.parameters[key];
        return index === undefined
          ? []
          : parameters(
              converted.schemas[index]!,
              key,
              converted.definitions,
              payload?.query !== undefined && "model" in payload.query,
            );
      });
      const body = payload?.body;
      const contentType = body && "model" in body ? body.contentType : undefined;
      const responses =
        plan.responses.length === 0
          ? { default: { description: "Response" } }
          : Object.fromEntries(
              plan.responses.map(({ status, index }) => [
                String(status),
                {
                  description: "Response",
                  ...(index === undefined
                    ? {}
                    : { content: { "application/json": { schema: converted.schemas[index] } } }),
                },
              ]),
            );
      const path = route.path.replace(/:(\w+)/g, "{$1}");
      (paths[path] ??= {})[route.method.toLowerCase()] = {
        ...operation,
        operationId:
          typeof operation?.operationId === "string" ? operation.operationId : route.handler.name,
        ...(params.length ? { parameters: params } : {}),
        ...(plan.body === undefined
          ? {}
          : {
              requestBody: {
                required: true,
                content: {
                  [contentType ?? "application/json"]: { schema: converted.schemas[plan.body] },
                },
              },
            }),
        responses,
      };
    }
    return [
      {
        kind: "document",
        path: "http.openapi",
        document: {
          openapi: "3.1.0",
          info: { title: graph.root.name, version: "1.0.0" },
          paths,
          components: { schemas: converted.definitions },
        },
      },
    ];
  },
};
