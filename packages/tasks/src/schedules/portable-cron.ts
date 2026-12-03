import type { NormalizedCron } from "../types/task-plan.js";
import { InvalidTaskSchedule } from "../errors/invalid-task-schedule.js";

/**
 * Persistent backends parse the cron text with their own parser, so they keep only what the text carries:
 * one of day of month or weekday, and the default daylight-overlap policy.
 */
export function assertPortableCron(schedule: NormalizedCron, id: string): void {
  const { cron } = schedule;
  const unportable =
    cron.days.size > 0 && cron.weekdays.size > 0
      ? "restricts both day of month and weekday"
      : cron.onDstOverlap !== "earlier"
        ? `uses the ${cron.onDstOverlap} daylight-overlap policy`
        : undefined;
  if (unportable) {
    throw new InvalidTaskSchedule({
      message: `Schedule ${id} ${unportable}, which a persistent backend cannot store; the in-process adapter can`,
    });
  }
}
