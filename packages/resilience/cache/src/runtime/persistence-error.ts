import { Persistence } from "effect/persistence";

export class CachePersistenceError extends Persistence.PersistenceError {
  declare readonly operation: "read" | "write" | "invalidate" | "encode" | "decode";
}
