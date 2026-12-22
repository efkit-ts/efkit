import { unstable_IdlePriority, unstable_scheduleCallback } from "scheduler";
import { afterAll } from "vitest";

// React's scheduler runs committed work, such as passive effects that read `window.event`, on later
// macrotasks and yields under load. An idle task runs only after that work, so the file waits for
// it before the environment removes `window`.
afterAll(
  () =>
    new Promise<void>((resolve) =>
      unstable_scheduleCallback(unstable_IdlePriority, () => resolve()),
    ),
);

// jsdom does not implement scrolling: a navigation scrolls to the top, and no test asserts it.
window.scrollTo = () => undefined;

// A test renders the page on the server and hydrates it in one process, which React warns about:
// in an application the two run in separate processes, so the warning does not occur there.
const error = console.error;
console.error = (...args: unknown[]) => {
  if (args.some((arg) => String(arg).includes("multiple renderers concurrently rendering"))) {
    return;
  }
  error(...args);
};
