import type { Class, Token } from "@effex/core/contracts";
import { UseLayer, UseModule } from "@effex/core";
import { applyDecorators } from "@effex/core/extension";
import { EventModule } from "@effex/events";
import type {
  JsonRegistry,
  TaskAdapter,
  TaskAdapterDefinition,
  TaskModuleOptions,
  TaskSchemas,
  TaskService,
  UseTasksOptions,
} from "../types/tasks.js";
import { TaskLifecycle } from "../events/task-lifecycle.js";
import { TaskModule } from "../task.module.js";

function isDefinition(adapter: unknown): adapter is TaskAdapterDefinition<TaskSchemas> {
  return (
    typeof adapter === "object" && adapter !== null && "provider" in adapter && "token" in adapter
  );
}

/**
 * Declares tasks on a module: the handlers, their schema registry, and one adapter, which is a token the
 * module provides or the definition `inProcessTasks()`, `bullMqTasks()` or `agendaTasks()` returns.
 */
export function UseTasks<const S extends JsonRegistry<S>>(
  options: UseTasksOptions<S>,
): (target: Class) => void {
  if (!options || !Array.isArray(options.handlers)) {
    throw new TypeError("Task handlers must be an array");
  }
  const { adapter, errorHandlers, handlers, middleware, schemas, token } = options;
  const definition = isDefinition(adapter) ? adapter : undefined;
  const tasks: TaskModuleOptions = {
    adapter: (definition ? definition.token : adapter) as Token<TaskAdapter<TaskSchemas>>,
    token: token as Token<TaskService<TaskSchemas>>,
    handlers,
    schemas,
    ...(errorHandlers !== undefined && { errorHandlers }),
  };
  const events = {
    handlers,
    lifecycle: TaskLifecycle,
    ...(errorHandlers !== undefined && { errorHandlers }),
    ...(middleware !== undefined && middleware.length > 0 && { middleware }),
  };
  return applyDecorators(
    ...(definition
      ? [definition.provider, ...(definition.providers ?? [])].map((provider) => UseLayer(provider))
      : []),
    UseModule(TaskModule.configure(() => tasks)),
    UseModule(
      EventModule.configure(() => events),
      { shared: true },
    ),
  );
}
