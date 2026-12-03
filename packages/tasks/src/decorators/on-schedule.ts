import type { HandlerClass } from "@effex/events";
import { SetMetadata } from "@effex/core/extension";
import { On } from "@effex/events";
import * as Cron from "effect/Cron";
import type { ScheduleDeclaration } from "../metadata/keys.js";
import type { OnScheduleOptions, ScheduleHandlerClass } from "../types/tasks.js";
import { isTaskName } from "../lib/task-name.js";
import { taskMetadata } from "../metadata/keys.js";

/**
 * Declares a handler that runs on a cron schedule. The schedule is fixed when the class is declared: it takes
 * no input and nothing rearranges it while the application runs.
 */
export function OnSchedule(cron: string | Cron.Cron, options: OnScheduleOptions = {}) {
  if (typeof cron !== "string" && !Cron.isCron(cron)) {
    throw new TypeError("@OnSchedule expects a cron expression or the Cron every() returns");
  }
  const { id, startFrom, timezone } = options;
  if (id !== undefined && !isTaskName(id)) {
    throw new TypeError(`@OnSchedule id must be a schedule id: ${String(id)}`);
  }
  if (
    startFrom !== undefined &&
    !(startFrom instanceof Date && !Number.isNaN(startFrom.getTime()))
  ) {
    throw new TypeError("@OnSchedule startFrom must be a valid Date");
  }
  if (timezone !== undefined && typeof timezone !== "string") {
    throw new TypeError("@OnSchedule timezone must be a named timezone");
  }
  // The timestamp is read here, so mutating the Date later cannot move the schedule.
  const declaration: ScheduleDeclaration = Object.freeze({
    cron,
    ...(startFrom !== undefined && { startFrom: startFrom.getTime() }),
    ...(timezone !== undefined && { timezone }),
  });
  return (target: ScheduleHandlerClass): void => {
    const scheduleId = id ?? target.name;
    if (!isTaskName(scheduleId)) {
      throw new TypeError(`@OnSchedule needs an id: ${target.name} has no usable class name`);
    }
    On(`task:schedule:${scheduleId}`)(target as HandlerClass);
    SetMetadata(taskMetadata.schedule, Object.freeze({ ...declaration, id: scheduleId }))(target);
  };
}
