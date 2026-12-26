import * as Context from "effect/Context";
import type { LifecycleContext } from "../types/core.js";

export const CurrentLifecycleContext = Context.Reference<LifecycleContext | undefined>(
  "efkit/CurrentLifecycleContext",
  { defaultValue: () => undefined },
);
