import { Context } from "effect";

export interface LifecycleInfo {
  readonly name: string;
  readonly stage: string;
}

export class CurrentLifecycle extends Context.Service<CurrentLifecycle, LifecycleInfo>()(
  "effex/CurrentLifecycle",
) {}
