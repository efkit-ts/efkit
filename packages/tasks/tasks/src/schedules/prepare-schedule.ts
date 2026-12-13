import type { TaskPlan } from "../types/task-plan.js";
import type { PreparedSchedule } from "../types/task-worker.js";
import type { TaskSchedule } from "../types/tasks.js";
import { InvalidTaskInput } from "../errors/invalid-task-input.js";
import { InvalidTaskSchedule } from "../errors/invalid-task-schedule.js";
import { UnknownTask } from "../errors/unknown-task.js";
import { firstOccurrence } from "../lib/first-occurrence.js";
import { snapshotJson } from "../lib/json-input.js";
import { isTaskName } from "../lib/task-name.js";
import { normalizeCron } from "./normalize-cron.js";
import { scheduleZone } from "./schedule-zone.js";

function validInstant(at: unknown, id: string): number | undefined {
  if (at === undefined) {
    return undefined;
  }
  if (!(at instanceof Date) || Number.isNaN(at.getTime())) {
    throw new InvalidTaskSchedule({ message: `Schedule ${id} needs "at" to be a valid Date` });
  }
  return at.getTime();
}

/** Validates and normalizes one `scheduleTask` call; nothing reaches an adapter before this passed. */
export function prepareSchedule(
  plan: TaskPlan,
  name: string,
  timing: TaskSchedule,
  input: unknown,
  now: number,
): PreparedSchedule {
  if (typeof name !== "string" || !plan.tasks.has(name)) {
    throw new UnknownTask({ name: String(name) });
  }
  if (timing === null || typeof timing !== "object") {
    throw new InvalidTaskSchedule({ message: `Schedule of ${name} needs an id and a time` });
  }
  const { id, at, repeat, timezone } = timing;
  if (!isTaskName(id)) {
    throw new InvalidTaskSchedule({
      message: `A schedule id is letters, digits, "_", "." and "-", without a colon or wildcard: ${String(id)}`,
    });
  }
  if (plan.scheduleIds.has(id)) {
    throw new InvalidTaskSchedule({
      message: `Schedule id ${id} belongs to an @OnSchedule handler`,
    });
  }
  const instant = validInstant(at, id);
  if (instant === undefined && repeat === undefined) {
    throw new InvalidTaskSchedule({ message: `Schedule ${id} needs "at" or "repeat"` });
  }
  const zone = scheduleZone(repeat, timezone, plan.timezone);
  const normalized =
    repeat === undefined
      ? undefined
      : normalizeCron(repeat, { ...(zone !== undefined && { timezone: zone }) });
  const snapshot = snapshotJson(input);
  if (!snapshot.valid) {
    throw new InvalidTaskInput({ message: `Input of schedule ${id}: ${snapshot.reason}` });
  }
  return Object.freeze({
    id,
    task: name,
    input: snapshot.value,
    repeat: normalized,
    first: normalized ? firstOccurrence(normalized.cron, now, instant) : (instant ?? now),
  });
}
