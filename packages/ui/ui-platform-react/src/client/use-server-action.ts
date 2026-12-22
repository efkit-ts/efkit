import type { Answered, Work } from "@efkit/ui-platform";
import { runAnswered } from "@efkit/ui-platform";
import { useContext } from "react";
import { LevelEnvironment } from "../services/level-environment.js";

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
  const environment = useContext(LevelEnvironment);
  if (!environment) {
    throw new Error(
      "useServerAction reads the environment of its page's module: render the component through Efkit",
    );
  }
  return (...args) =>
    runAnswered(environment, () => fn(...args) as Work<Result>) as Promise<Answered<Result>>;
}
