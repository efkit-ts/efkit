import type { Schema } from "effect";
import { createToken } from "@efkit/core/extension";
import type { TrpcMethod } from "../types/trpc.js";

export const trpcDeclarations = Object.freeze({
  procedure: createToken<TrpcMethod>("trpc/procedure"),
  payload: createToken<Schema.Constraint>("trpc/payload"),
  response: createToken<Schema.Constraint>("trpc/response"),
});
