import type { TaskJob } from "../types/task-plan.js";

interface Sized {
  readonly value: string;
  readonly rest: string;
}

/** Reads `${length}-${value}` at the start of `body`; `undefined` when it is not there. */
function sizedPart(body: string): Sized | undefined {
  const separator = body.indexOf("-");
  if (separator === -1) {
    return undefined;
  }
  const length = Number(body.slice(0, separator));
  const start = separator + 1;
  if (!Number.isSafeInteger(length) || length <= 0) {
    return undefined;
  }
  const value = body.slice(start, start + length);
  return value.length === length ? { value, rest: body.slice(start + length) } : undefined;
}

function scheduledJob(id: string, data: unknown): TaskJob {
  const record = data as { task?: unknown; input?: unknown } | null;
  if (record === null || typeof record !== "object" || typeof record.task !== "string") {
    throw new Error(`Schedule ${id} carries no task`);
  }
  return { kind: "task", name: record.task, input: record.input };
}

/**
 * The job a backend hands its worker, read back from the name `taskBackendKeys` gave it and the data stored
 * beside it. A name this adapter never wrote is an error: the job fails instead of reaching a handler.
 */
export function backendJob(namespace: string, name: string, data: unknown): TaskJob {
  const manual = name.startsWith("effex-task-") ? sizedPart(name.slice(11)) : undefined;
  if (manual?.rest === "") {
    return { kind: "task", name: manual.value, input: data };
  }
  for (const [prefix, kind] of [
    ["effex-schedule-", "schedule"],
    ["effex-scheduled-", "scheduled"],
  ] as const) {
    if (!name.startsWith(prefix)) {
      continue;
    }
    const schedule = sizedPart(name.slice(prefix.length));
    if (schedule?.value !== namespace || !schedule.rest.startsWith("-")) {
      continue;
    }
    const id = sizedPart(schedule.rest.slice(1));
    if (id?.rest === "") {
      return kind === "schedule"
        ? { kind: "schedule", id: id.value }
        : scheduledJob(id.value, data);
    }
  }
  throw new Error(`Unknown task job "${name}" in queue ${namespace}`);
}
