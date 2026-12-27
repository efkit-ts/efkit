import * as Context from "effect/Context";

export interface LifecycleInfo {
  readonly name: string;
  readonly stage: string;
}

export class CurrentLifecycle extends Context.Service<CurrentLifecycle, LifecycleInfo>()(
  "efkit/CurrentLifecycle",
) {}
