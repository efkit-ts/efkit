import type { MetadataReader, ModuleClass } from "@efkit/core/contracts";
import type { HandlerClass } from "@efkit/events";
import { Schema } from "effect";
import type { ScheduleDeclaration } from "../metadata/keys.js";
import type { DeclaredSchedule, TaskEntry, TaskPlan } from "../types/task-plan.js";
import type { TaskModuleOptions, TaskSchemas } from "../types/tasks.js";
import { isTaskName } from "../lib/task-name.js";
import { taskMetadata } from "../metadata/keys.js";
import { normalizeCron } from "../schedules/normalize-cron.js";
import { scheduleZone } from "../schedules/schedule-zone.js";

type Declared = ScheduleDeclaration & { readonly id: string };

function declaredTask(
  handler: HandlerClass,
  name: string,
  schemas: TaskSchemas,
  reader: MetadataReader,
  tasks: Map<string, TaskEntry>,
): TaskEntry {
  const model = reader.get(taskMetadata.payload, handler);
  if (model === undefined || !Schema.isSchema(model)) {
    throw new Error(`${handler.name} needs @Payload(Model) from @efkit/schema/tasks`);
  }
  if (!Object.hasOwn(schemas, name)) {
    throw new Error(`Task "${name}" has no entry in the schema registry`);
  }
  if (schemas[name] !== model) {
    throw new Error(`@Payload of ${handler.name} is not the registry schema of task "${name}"`);
  }
  const previous = tasks.get(name);
  if (previous) {
    throw new Error(`Task "${name}" is declared by ${previous.handler.name} and ${handler.name}`);
  }
  const entry: TaskEntry = Object.freeze({ name, handler, schema: model });
  tasks.set(name, entry);
  return entry;
}

function declaredSchedule(
  handler: HandlerClass,
  declaration: Declared,
  ids: Set<string>,
  timezone: string | undefined,
): DeclaredSchedule {
  const { id } = declaration;
  if (ids.has(id)) {
    throw new Error(`Schedule "${id}" is declared by two handlers`);
  }
  ids.add(id);
  try {
    const zone = scheduleZone(declaration.cron, declaration.timezone, timezone);
    return Object.freeze({
      id,
      handler,
      cron: normalizeCron(declaration.cron, {
        ...(zone !== undefined && { timezone: zone }),
      }),
      startFrom: declaration.startFrom,
    });
  } catch (error) {
    throw new Error(`@OnSchedule "${id}" of ${handler.name}: ${(error as Error).message}`, {
      cause: error,
    });
  }
}

/**
 * Validates one `@UseTasks` registration against its handlers' decorators and builds its plan.
 * `timezone` is the application's zone, used by schedules that name none.
 */
export function planTasks<S extends TaskSchemas>(
  options: TaskModuleOptions<S>,
  owner: ModuleClass,
  reader: MetadataReader,
  timezone?: string,
): TaskPlan {
  const { handlers, schemas } = options;
  if (schemas === null || typeof schemas !== "object" || Array.isArray(schemas)) {
    throw new TypeError("Tasks requires a schema registry");
  }
  for (const [name, schema] of Object.entries(schemas)) {
    if (!isTaskName(name) || !Schema.isSchema(schema)) {
      throw new TypeError(`Registry entry "${name}" must name a task and give an Effect schema`);
    }
  }
  const tasks = new Map<string, TaskEntry>();
  const schedules: DeclaredSchedule[] = [];
  const scheduleIds = new Set<string>();
  for (const handler of handlers) {
    const task = reader.get(taskMetadata.task, handler);
    const schedule = reader.get(taskMetadata.schedule, handler);
    if ((task === undefined) === (schedule === undefined)) {
      throw new Error(`${handler.name} needs exactly one @OnTask or @OnSchedule declaration`);
    }
    if (task !== undefined) {
      declaredTask(handler, task, schemas, reader, tasks);
      continue;
    }
    if (reader.has(taskMetadata.payload, handler)) {
      throw new Error(`${handler.name} runs on a schedule and takes no @Payload`);
    }
    schedules.push(declaredSchedule(handler, schedule!, scheduleIds, timezone));
  }
  for (const name of Object.keys(schemas)) {
    if (!tasks.has(name)) {
      throw new Error(`Registry task "${name}" has no @OnTask handler`);
    }
  }
  return Object.freeze({
    owner,
    handlers: Object.freeze([...handlers]),
    tasks,
    schedules: Object.freeze(schedules),
    scheduleIds,
    timezone,
  });
}
