import type { RpcSchema } from "@effex/rpc";
import { toJsonSchemas } from "@effex/schema";
import { JsonSchema } from "effect";
import type { trpcMethods } from "./trpc-methods.js";

/** The OpenAPI 3.1 description of the procedures, read from their schemas. */
export function trpcOpenApi(methods: ReturnType<typeof trpcMethods>, basePath = "/"): RpcSchema {
  const [first, ...rest] = methods.flatMap((method) => [method.input, method.output]);
  const document = first
    ? JsonSchema.toMultiDocumentOpenApi3_1(toJsonSchemas([first, ...rest]))
    : { schemas: [], definitions: {} };
  const paths = Object.fromEntries(
    methods.map((method, index) => {
      const input = document.schemas[index * 2]!;
      const query = method.type === "query";
      return [
        `${basePath}${method.name}`,
        {
          [query ? "get" : "post"]: {
            operationId: method.name,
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
    protocol: "trpc",
    openapi: "3.1.0",
    info: { title: "tRPC", version: "1.0.0" },
    paths,
    components: { schemas: document.definitions },
  };
}
