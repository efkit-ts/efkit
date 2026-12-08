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

function resolveSchema(schema: JsonSchema.JsonSchema, definitions: JsonSchema.Definitions) {
  const ref = schema["$ref"];
  const prefix = "#/components/schemas/";
  return typeof ref === "string" && ref.startsWith(prefix)
    ? definitions[
        decodeURIComponent(ref.slice(prefix.length)).replaceAll("~1", "/").replaceAll("~0", "~")
      ]
    : schema;
}

interface Parameter {
  readonly name: string;
  readonly in: "path" | "query" | "header";
  readonly required: boolean;
  readonly schema: unknown;
  readonly style?: "form" | "deepObject";
  readonly explode?: boolean;
}

function bracketParameters(
  name: string,
  schema: unknown,
  required: boolean,
  definitions: JsonSchema.Definitions,
  depth = 0,
): Parameter[] {
  const resolved = Predicate.isObject(schema) ? resolveSchema(schema, definitions) : undefined;
  const type = resolved?.["type"];
  const properties = resolved?.["properties"];
  const binding = { in: "query", required, schema } as const;
  if (type === "object") {
    if (depth < 8 && Predicate.isObject(properties) && Object.keys(properties).length > 0) {
      const keys = resolved?.["required"];
      return Object.entries(properties).flatMap(([key, value]) =>
        bracketParameters(
          `${name}[${key}]`,
          value,
          required && Array.isArray(keys) && keys.includes(key),
          definitions,
          depth + 1,
        ),
      );
    }
    return [{ ...binding, name, style: "deepObject", explode: true }];
  }
  return type === "array" && depth > 0
    ? [{ ...binding, name: `${name}[]`, style: "form", explode: true }]
    : [{ ...binding, name }];
}

function parameters(
  schema: JsonSchema.JsonSchema,
  location: "path" | "query" | "header",
  definitions: JsonSchema.Definitions,
  bracketed?: boolean,
): Parameter[] {
  const resolved = resolveSchema(schema, definitions);
  const properties = resolved?.["properties"];
  if (!Predicate.isObject(properties)) {
    return [];
  }
  const required = Array.isArray(resolved?.["required"]) ? resolved["required"] : [];
  return Object.entries(properties).flatMap(([name, value]) =>
    bracketed
      ? bracketParameters(name, value, required.includes(name), definitions)
      : [
          {
            name,
            in: location,
            required: location === "path" || required.includes(name),
            schema: value,
          },
        ],
  );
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
        const input = payload?.[key];
        const schema = input && "prepare" in input && !S.isSchema(input) ? input.model : input;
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
      const query = payload?.query;
      const operation = graph.metadata.get(documentation.operation, route.handler);
      const params = (["path", "query", "header"] as const).flatMap((key) => {
        const index = plan.parameters[key];
        return index === undefined
          ? []
          : parameters(
              converted.schemas[index]!,
              key,
              converted.definitions,
              key === "query" && query && "prepare" in query && !S.isSchema(query)
                ? query.bracketed
                : undefined,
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
