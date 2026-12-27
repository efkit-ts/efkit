import type { MetadataReader } from "@efkit/core/contracts";
import type { HandlerClass } from "@efkit/events";
import type { RpcRegistration } from "@efkit/rpc";
import type * as Schema from "effect/Schema";
import type { SchemaGenerator } from "./types.js";
import { rpcOperations } from "./rpc-operations.js";
import { rpcRegistrations } from "./rpc-registrations.js";

type Operation = { readonly summary?: string } & Record<string, unknown>;

interface JsonRpcMethod {
  readonly handler: HandlerClass;
  readonly name: string;
  readonly payload: Schema.Top;
  readonly response: Schema.Top;
}

interface JsonRpcGenerator {
  readonly methods: (
    registrations: readonly RpcRegistration[],
    metadata: MetadataReader,
  ) => readonly JsonRpcMethod[];
  readonly openRpc: (
    methods: readonly JsonRpcMethod[],
    operations: ReadonlyMap<HandlerClass, Operation | undefined>,
    path?: string,
  ) => unknown;
}

function jsonRpcGenerator(value: unknown): JsonRpcGenerator {
  if (
    typeof value !== "object" ||
    value === null ||
    !("methods" in value) ||
    typeof value.methods !== "function" ||
    !("openRpc" in value) ||
    typeof value.openRpc !== "function"
  ) {
    throw new TypeError("JSON-RPC adapter must provide schema generation");
  }
  return value as JsonRpcGenerator;
}

export const jsonRpcOpenRpcGenerator = {
  type: "openrpc",
  generate(graph, owner) {
    return rpcRegistrations(graph, owner)
      .filter(
        ({ definition, registrations }) =>
          definition.protocol === "jsonrpc" &&
          registrations.some(({ handlers }) => handlers.length > 0),
      )
      .map(({ definition, registrations }, index) => {
        const path = definition.settings?.["path"];
        const generator = jsonRpcGenerator(definition.generator);
        return {
          kind: "document" as const,
          path: index === 0 ? "jsonrpc.openrpc" : `jsonrpc.${index + 1}.openrpc`,
          document: generator.openRpc(
            generator.methods(registrations, graph.metadata),
            rpcOperations(graph, registrations),
            typeof path === "string" ? path : undefined,
          ),
        };
      });
  },
} satisfies SchemaGenerator;
