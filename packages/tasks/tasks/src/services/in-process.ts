import { createToken } from "@efkit/core/extension";
import type {
  InProcessTasksOptions,
  JsonRegistry,
  TaskAdapter,
  TaskAdapterDefinition,
} from "../types/tasks.js";
import { InProcessTasks } from "./in-process-tasks.js";

/**
 * An adapter that runs tasks in this process: a bounded FIFO, one worker and timers for schedules.
 * Accepted work is lost when the process exits. `token` names it for injection; one is generated when omitted.
 */
export function inProcessTasks<const S extends JsonRegistry<S>>(
  options: InProcessTasksOptions = {},
  token = createToken<TaskAdapter<S>>("tasks/in-process"),
): TaskAdapterDefinition<S> {
  return {
    token,
    // A new adapter for each application that registers the definition.
    provider: {
      token,
      use: class extends InProcessTasks<S> {
        constructor() {
          super(options);
        }
      },
    },
  };
}
