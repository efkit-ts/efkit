import * as Context from "effect/Context";
import type { Operation } from "../types/operation.js";

/** The operation the current fiber runs in; absent outside `OperationScope.run`. */
export const CurrentOperation = Context.Reference<Operation | undefined>("efkit/CurrentOperation", {
  defaultValue: () => undefined,
});
