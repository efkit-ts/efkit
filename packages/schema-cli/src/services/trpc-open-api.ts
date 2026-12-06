import type { HandlerClass } from "@efkit/events";
import { trpcMethods } from "@efkit/rpc-trpc";
import { toJsonSchemas } from "@efkit/schema";
import { JsonSchema } from "effect";

/** The `@Operation` metadata of a handler, as core stores it. */
type Operation = { readonly summary?: string } & Record<string, unknown>;

export function trpcOpenApi(
  methods: ReturnType<typeof trpcMethods>,
  operations: ReadonlyMap<HandlerClass, Operation | undefined>,
  basePath = "/",
) {
  const [first, ...rest] = methods.flatMap((method) => [method.input, method.output]);
  const document = first
    ? JsonSchema.toMultiDocumentOpenApi3_1(toJsonSchemas([first, ...rest]))
    : { schemas: [], definitions: {} };
  const paths = Object.fromEntries(
    methods.map((method, index) => {
      const input = document.schemas[index * 2]!;
      const query = method.type === "query";
      const operation = operations.get(method.handler);
      return [
        `${basePath}${method.name}`,
        {
          [query ? "get" : "post"]: {
            ...operation,
            operationId:
              typeof operation?.operationId === "string" ? operation.operationId : method.name,
            ...(query
              ? {
                  parameters: [
                    {
                      name: "input",
                      in: "query",
                      content: { "application/json": { schema: input } },
                    },
                  ],
                }
              : { requestBody: { content: { "application/json": { schema: input } } } }),
            responses: {
              "200": {
                description: "tRPC result envelope",
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      required: ["result"],
                      properties: {
                        result: {
                          type: "object",
                          required: ["data"],
                          properties: { data: document.schemas[index * 2 + 1]! },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      ];
    }),
  );
  return {
    openapi: "3.1.0",
    info: { title: "tRPC", version: "1.0.0" },
    paths,
    components: { schemas: document.definitions },
  };
}
