import type * as Cron from "effect/Cron";
import { createToken } from "@efkit/core/contracts";

/** What `@OnSchedule` wrote when it ran: the cron before normalization, and the `startFrom` timestamp. */
export interface ScheduleDeclaration {
  readonly cron: string | Cron.Cron;
  readonly timezone?: string | undefined;
  readonly startFrom?: number | undefined;
}

/** What a scheduled handler carries beyond its `task:schedule:<id>` event. A task's payload is `@efkit/schema`'s own `@Payload` declaration. */
export const taskMetadata = Object.freeze({
  schedule: createToken<ScheduleDeclaration>("tasks:schedule"),
});
