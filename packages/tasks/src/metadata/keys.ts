import type { Schema } from "effect";
import type * as Cron from "effect/Cron";
import { createToken } from "@efkit/core/contracts";

/** What `@OnSchedule` wrote when it ran: the cron before normalization, and the `startFrom` timestamp. */
export interface ScheduleDeclaration {
  readonly cron: string | Cron.Cron;
  readonly timezone?: string | undefined;
  readonly startFrom?: number | undefined;
}

/** One typed token per declaration a handler carries; `payload` is the model `@efkit/schema/tasks` recorded. */
export const taskMetadata = Object.freeze({
  task: createToken<string>("tasks:task"),
  schedule: createToken<ScheduleDeclaration & { readonly id: string }>("tasks:schedule"),
  payload: createToken<Schema.Constraint>("tasks:payload"),
});
