import type { HandlerClass } from "@efkit/events";
import { OpenRpc, Rpc, RpcGroup } from "effect/rpc";
import type { JsonRpcMethodDeclaration } from "../types/json-rpc.js";

type Operation = { readonly summary?: string } & Record<string, unknown>;

/**
 * The OpenRPC document of the declared methods: one contract per method, its summary and
 * description taken from `@Operation`, and a server at `path` when the path is known.
 */
export function jsonRpcOpenRpc(
  methods: readonly JsonRpcMethodDeclaration[],
  operations: ReadonlyMap<HandlerClass, Operation | undefined>,
  path?: string,
) {
  const group = RpcGroup.make(
    ...methods.map((method) => {
      const { summary, description } = operations.get(method.handler) ?? {};
      return Rpc.make(method.name, {
        payload: method.payload,
        success: method.response,
      }).annotateMerge(
        OpenRpc.annotations({
          ...(typeof summary === "string" && { summary }),
          ...(typeof description === "string" && { description }),
        }),
      );
    }),
  );
  return OpenRpc.fromRpcGroup(group, {
    info: { title: "JSON-RPC", version: "1.0.0" },
    ...(path === undefined ? {} : { servers: [{ name: "default", url: path }] }),
  });
}
