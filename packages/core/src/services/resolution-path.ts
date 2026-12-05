import { Context } from "effect";
import type { Token } from "../types/core.js";

/** The scoped providers being resolved on this fiber; a repeat is a cycle. */
export const ResolutionPath = Context.Reference<readonly Token[]>("efkit/ResolutionPath", {
  defaultValue: () => [],
});
