import { On } from "@efkit/events";

/**
 * Declare the `jsonrpc:<name>` event; `@Payload` and `@Response` declare its schemas. The name is
 * unique across the adapter's registrations and may not start with the `rpc.` prefix JSON-RPC reserves.
 */
export function JsonRpcMethod(name: string) {
  if (typeof name !== "string" || name === "" || /[\s:*{}]/.test(name) || name.startsWith("rpc.")) {
    throw new TypeError(
      "Invalid JSON-RPC method: expected a name outside the reserved rpc. prefix",
    );
  }
  return On(`jsonrpc:${name}`);
}
