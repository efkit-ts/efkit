import type { TaskPlan } from "../types/task-plan.js";
import type { TaskWorker } from "../types/task-worker.js";
import type { TaskTiming } from "../types/tasks.js";
import { InvalidTaskSchedule } from "../errors/invalid-task-schedule.js";
import { TaskUnavailable } from "../errors/task-unavailable.js";
import { isTaskName } from "../lib/task-name.js";
import { prepareSchedule } from "../schedules/prepare-schedule.js";

/** One `@UseTasks` registration while the application runs: its plan, its `TaskService`, and its worker. */
export class TaskRegistration {
  #worker: TaskWorker | undefined;
  #now: () => number = () => Date.now();
  #tail: Promise<unknown> = Promise.resolve();

  constructor(readonly plan: TaskPlan) {}

  /** Called when the worker is acquired. `now` is the application's clock, so tests can move it. */
  attach(worker: TaskWorker, now: () => number): void {
    this.#worker = worker;
    this.#now = now;
  }

  scheduleTask(name: string, timing: TaskTiming, input: unknown): Promise<string> {
    return this.#ordered(() => {
      const prepared = prepareSchedule(this.plan, name, timing, input, this.#now());
      return this.#worker!.schedule(prepared).then(() => prepared.id);
    });
  }

  unscheduleTask(id: string): Promise<void> {
    if (!isTaskName(id)) {
      return Promise.reject(
        new InvalidTaskSchedule({ message: `A schedule id is required: ${String(id)}` }),
      );
    }
    return this.#ordered(() => this.#worker!.unschedule(id));
  }

  /** Calls reach the worker one after another, in call order. */
  #ordered<T>(call: () => Promise<T>): Promise<T> {
    const run = this.#tail.then(() =>
      this.#worker
        ? call()
        : Promise.reject(new TaskUnavailable({ message: "Tasks are not started" })),
    );
    this.#tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}
