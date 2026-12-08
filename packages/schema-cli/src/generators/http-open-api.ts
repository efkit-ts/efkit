import type { ModuleClass, ModuleGraph } from "@efkit/core/contracts";
import type { EventUse, HandlerClass } from "@efkit/events";
import type { HttpPayloadOptions, HttpUse, RegisteredHttpRoute } from "@efkit/http";
import type { Schema } from "effect";
import { documentation } from "@efkit/core";
import { EventModule } from "@efkit/events";
import { HttpModule, registeredRoutes } from "@efkit/http";
import { schemaMetadata, toJsonSchemas } from "@efkit/schema";
import { JsonSchema, Predicate, Schema as S, SchemaAST } from "effect";
import type { SchemaGenerator } from "../types/generator.js";

interface RouteSchemas {
  readonly route: RegisteredHttpRoute;
  readonly payload: HttpPayloadOptions | undefined;
  readonly parameters: Readonly<Partial<Record<"path" | "query" | "header", number>>>;
  readonly body: number | undefined;
  readonly responses: readonly { readonly status: number; readonly indexes: readonly number[] }[];
  readonly defaultResponse: boolean;
}

function errorHandlers(graph: ModuleGraph) {
  const owners = new Map<ModuleClass, Set<HandlerClass>>();
  for (const use of graph.uses) {
    if (use.module !== EventModule || use.deferred) {
      continue;
    }
    const { owner, options } = use as EventUse;
    const handlers = owners.get(owner) ?? new Set<HandlerClass>();
    for (const handler of options?.errorHandlers ?? []) {
      handlers.add(handler);
    }
    owners.set(owner, handlers);
  }
  return owners;
}

function operationIds(
  routes: readonly { route: RegisteredHttpRoute; explicit: string | undefined }[],
) {
  const counts = new Map<string, number>();
  const reserved = new Set<string>();
  for (const { route, explicit } of routes) {
    if (explicit !== undefined) {
      reserved.add(explicit);
    } else {
      const name = route.handler.name;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  const ids = new Map<RegisteredHttpRoute, string>();
  for (const { route, explicit } of routes) {
    const name = route.handler.name;
    if (explicit !== undefined) {
      ids.set(route, explicit);
    } else if (counts.get(name) === 1 && !reserved.has(name)) {
      ids.set(route, name);
      reserved.add(name);
    }
  }
  for (const { route } of routes) {
    if (ids.has(route)) {
      continue;
    }
    const base = `${route.handler.name}_${route.method.toLowerCase()}${route.path.replaceAll(/[^a-zA-Z0-9]+/g, "_")}`;
    let id = base;
    let suffix = 2;
    while (reserved.has(id)) {
      id = `${base}_${suffix++}`;
    }
    ids.set(route, id);
    reserved.add(id);
  }
  return ids;
}

function querySerialization(schema: Schema.Constraint | undefined) {
  const styles = new Map<string, { style?: string; explode?: boolean }>();
  if (!schema) {
    return styles;
  }
  let ast = SchemaAST.toEncoded(schema.ast);
  const seen = new Set<SchemaAST.AST>();
  while (SchemaAST.isSuspend(ast) && !seen.has(ast)) {
    seen.add(ast);
    ast = ast.thunk();
  }
  if (!SchemaAST.isObjects(ast)) {
    return styles;
  }
  for (const field of ast.propertySignatures) {
    if (typeof field.name !== "string") {
      continue;
    }
    const annotations = field.type.context?.annotations;
    const style = annotations?.["style"];
    const explode = annotations?.["explode"];
    if (
      style === "form" ||
      style === "spaceDelimited" ||
      style === "pipeDelimited" ||
      style === "deepObject"
    ) {
      styles.set(field.name, {
        style,
        ...(typeof explode === "boolean" ? { explode } : {}),
      });
    } else if (typeof explode === "boolean") {
      styles.set(field.name, { explode });
    }
  }
  return styles;
}

function parameters(
  schema: JsonSchema.JsonSchema,
  location: "path" | "query" | "header",
  definitions: JsonSchema.Definitions,
  serialization: ReturnType<typeof querySerialization>,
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
    schema: value,
    ...(location === "query" ? serialization.get(name) : undefined),
  }));
}

export const httpOpenApiGenerator: SchemaGenerator = {
  type: "openapi",
  generate(graph, owner) {
    const uses = graph.uses.filter(
      (use): use is HttpUse => use.module === HttpModule && !use.deferred,
    );
    const allRoutes = registeredRoutes(uses, graph.metadata);
    const ids = operationIds(
      allRoutes.map((route) => {
        const operation = graph.metadata.get(documentation.operation, route.handler);
        return {
          route,
          explicit: typeof operation?.operationId === "string" ? operation.operationId : undefined,
        };
      }),
    );
    const routes = allRoutes.filter((route) => !owner || route.owner === owner);
    if (routes.length === 0) {
      return [];
    }
    const schemas: Schema.Constraint[] = [];
    const add = (schema: Schema.Constraint) => schemas.push(schema) - 1;
    const errors = errorHandlers(graph);
    const plans: RouteSchemas[] = routes.map((route) => {
      const payload = graph.metadata.get(schemaMetadata.payload, route.handler) as
        | HttpPayloadOptions
        | undefined;
      const fields: Partial<Record<"path" | "query" | "header", number>> = {};
      for (const key of ["path", "query", "header"] as const) {
        const schema = payload?.[key];
        if (schema) {
          fields[key] = add(schema);
        }
      }
      const body = payload?.body;
      const bodyModel = body === undefined ? undefined : "model" in body ? body.model : body;
      const responses = new Map<number, Set<Schema.Constraint>>();
      const routeResponses = graph.metadata.get(schemaMetadata.responses, route.handler) ?? [];
      const handlers = [
        ...(errors.get(route.owner) ?? []),
        ...(route.owner === graph.root ? [] : (errors.get(graph.root) ?? [])),
      ];
      for (const handler of [route.handler, ...handlers]) {
        for (const { status, model } of graph.metadata.get(schemaMetadata.responses, handler) ??
          []) {
          if (status === undefined) {
            continue;
          }
          if (!S.isSchema(model)) {
            throw new TypeError(`${handler.name} HTTP response must be an Effect schema`);
          }
          const models = responses.get(status) ?? new Set<Schema.Constraint>();
          models.add(model);
          responses.set(status, models);
        }
      }
      return {
        route,
        payload,
        parameters: fields,
        body: bodyModel === undefined ? undefined : add(bodyModel),
        defaultResponse: !routeResponses.some(({ status }) => status !== undefined),
        responses: [...responses].map(([status, models]) => ({
          status,
          indexes: [...models].map(add),
        })),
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
      const serialization = querySerialization(payload?.query);
      const params = (["path", "query", "header"] as const).flatMap((key) => {
        const index = plan.parameters[key];
        return index === undefined
          ? []
          : parameters(converted.schemas[index]!, key, converted.definitions, serialization);
      });
      const body = payload?.body;
      const contentType = body && "model" in body ? body.contentType : undefined;
      const responses = Object.fromEntries([
        ...(plan.defaultResponse ? [["default", { description: "Response" }]] : []),
        ...plan.responses.map(({ status, indexes }) => [
          String(status),
          {
            description: "Response",
            content: {
              "application/json": {
                schema: plan.defaultResponse
                  ? { anyOf: [{}, ...indexes.map((index) => converted.schemas[index])] }
                  : indexes.length === 1
                    ? converted.schemas[indexes[0]!]
                    : { anyOf: indexes.map((index) => converted.schemas[index]) },
              },
              ...(plan.defaultResponse ? { "*/*": { schema: {} } } : {}),
            },
          },
        ]),
      ]);
      const path = route.path.replace(/:(\w+)/g, "{$1}");
      (paths[path] ??= {})[route.method.toLowerCase()] = {
        ...operation,
        operationId: ids.get(route)!,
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
