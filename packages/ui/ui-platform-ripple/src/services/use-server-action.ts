import type { Work } from "@efkit/ui-platform";
import type { Answered } from "./run-answered.js";
import { RippleUiEnvironment } from "./ripple-environment.js";
import { runAnswered } from "./run-answered.js";

/**
 * A call of a server function the component writes: a function expression whose body starts with
 * `"use server"`, a generator or an async function. The Vite plugin keeps its body on the server
 * and gives the browser a request in its place; the server runs it in the page's environment, so a
 * generator reads the module's services with `yield*`. A function that returns an Effect `Stream`
 * is answered as an `AsyncIterable` of its elements.
 */
export function useServerAction<Arguments extends readonly unknown[], Result>(
  fn: (...args: Arguments) => Work<Result> | PromiseLike<Result>,
): (...args: Arguments) => Promise<Answered<Result>> {
  const environment = RippleUiEnvironment.get();
  return (...args) =>
    runAnswered(environment, () => fn(...args) as Work<Result>) as Promise<Answered<Result>>;
}
