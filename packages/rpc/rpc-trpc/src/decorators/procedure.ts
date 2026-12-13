import { On } from "@efkit/events";
import type { TrpcMethod } from "../types/trpc.js";

/** Declare the `trpc:<type>.<name>` event as a query or mutation; `@Payload` and `@Response` declare its schemas. */
export function Procedure(name: string, type: TrpcMethod["type"]) {
  if (
    typeof name !== "string" ||
    !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ||
    (type !== "query" && type !== "mutation")
  ) {
    throw new TypeError("Invalid tRPC procedure: expected a name and a query or mutation type");
  }
  return On(`trpc:${type}.${name}`);
}
