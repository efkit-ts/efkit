import * as Cron from "effect/Cron";

/** The first cron instant after `now`, and at or after `notBefore` when that is later. */
export function firstOccurrence(cron: Cron.Cron, now: number, notBefore?: number): number {
  const cursor = notBefore !== undefined && notBefore > now ? notBefore - 1 : now;
  return Cron.next(cron, cursor).getTime();
}
