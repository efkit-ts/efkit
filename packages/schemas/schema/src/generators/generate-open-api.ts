import type { HttpPayloadOptions } from "@efkit/http";
import type * as Schema from "effect/Schema";
import * as JsonSchema from "effect/JsonSchema";
import * as Predicate from "effect/Predicate";
import * as S from "effect/Schema";
import type { HttpDeclaration } from "./declarations.js";
import { toJsonSchemas } from "../schemas/to-json-schemas.js";

type ParameterLocation = "path" | "query" | "header";

interface RouteSchemas {
  readonly route: HttpDeclaration;
  readonly payload: HttpPayloadOptions | undefined;
  readonly parameters: Readonly<Partial<Record<ParameterLocation, number>>>;
  readonly body: number | undefined;
  readonly responses: readonly { readonly status: number; readonly index?: number }[];
}

function parameters(
  schema: JsonSchema.JsonSchema,
  location: ParameterLocation,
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

export function generateOpenApi(title: string, routes: readonly HttpDeclaration[]) {
  if (routes.length === 0) {
    return undefined;
  }
  const schemas: Schema.Constraint[] = [];
  const add = (schema: Schema.Constraint) => schemas.push(schema) - 1;
  const plans: RouteSchemas[] = routes.map((route) => {
    const { payload } = route;
    const fields: Partial<Record<ParameterLocation, number>> = {};
    for (const key of ["path", "query", "header"] as const) {
      const schema = payload?.[key];
      if (schema) {
        fields[key] = add(schema);
      }
    }
    const body = payload?.body;
    let bodyModel: Schema.Constraint | undefined;
    if (body === undefined) {
      bodyModel = undefined;
    } else if ("model" in body) {
      bodyModel = body.model;
    } else {
      bodyModel = body;
    }
    return {
      route,
      payload,
      parameters: fields,
      body: bodyModel === undefined ? undefined : add(bodyModel),
      responses: route.responses.flatMap(({ status, model }) => {
        if (status === undefined) {
          return [];
        }
        if (!S.isSchema(model)) {
          throw new TypeError(`${route.handlerName} HTTP response must be an Effect schema`);
        }
        return [status === 204 ? { status } : { status, index: add(model) }];
      }),
    };
  });
  const [first, ...rest] = schemas;
  const converted = first
    ? JsonSchema.toMultiDocumentOpenApi3_1(toJsonSchemas([first, ...rest]))
    : { schemas: [], definitions: {} };
  const paths = new Map<string, Map<string, unknown>>();
  for (const plan of plans) {
    const { route, payload } = plan;
    const { operation } = route;
    const params = (["path", "query", "header"] as const).flatMap((key) => {
      const index = plan.parameters[key];
      return index === undefined
        ? []
        : parameters(
            converted.schemas[index]!,
            key,
            converted.definitions,
            payload?.query?.ast.annotations?.["queryStyle"] === "deepObject",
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
    const methods = paths.get(path) ?? new Map<string, unknown>();
    paths.set(path, methods);
    methods.set(route.method.toLowerCase(), {
      ...operation,
      operationId:
        typeof operation?.operationId === "string" ? operation.operationId : route.handlerName,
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
    });
  }
  return {
    openapi: "3.1.0",
    info: { title, version: "1.0.0" },
    paths: Object.fromEntries(
      [...paths].map(([path, methods]) => [path, Object.fromEntries(methods)]),
    ),
    components: { schemas: converted.definitions },
  };
}
