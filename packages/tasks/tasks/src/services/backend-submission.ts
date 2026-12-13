import type { TaskPlan } from "../types/task-plan.js";
import type { TaskGate } from "./task-gate.js";
import { InvalidTaskInput } from "../errors/invalid-task-input.js";
import { UnknownTask } from "../errors/unknown-task.js";
import { snapshotJson } from "../lib/json-input.js";

/**
 * The `trigger` of a persistent adapter: the input must be JSON data, admission comes from the gate, and the
 * backend call is made only then. It resolves when the backend accepted the job.
 */
export async function submitToBackend(
  gate: TaskGate,
  plan: () => TaskPlan | undefined,
  name: string,
  input: unknown,
  send: (input: unknown) => Promise<void>,
): Promise<void> {
  const snapshot = snapshotJson(input);
  if (!snapshot.valid) {
    throw new InvalidTaskInput({ message: snapshot.reason });
  }
  await gate.wait();
  gate.assertOpen();
  if (!plan()?.tasks.has(name)) {
    throw new UnknownTask({ name: String(name) });
  }
  await send(snapshot.value);
}
