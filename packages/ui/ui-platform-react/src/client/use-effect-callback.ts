import type { Answered, Work } from "@efkit/ui-platform";
import { runAnswered } from "@efkit/ui-platform";
import { useContext } from "react";
import { LevelEnvironment } from "../services/level-environment.js";

/**
 * Wraps a function that returns `Work` so calling it runs the work locally in the page's
 * environment, with no server roundtrip or compile step. The application owns native events and
 * calls `preventDefault()` synchronously itself.
 */
export function useEffectCallback<Arguments extends readonly unknown[], Result>(
  fn: (...args: Arguments) => Work<Result>,
): (...args: Arguments) => Promise<Answered<Result>> {
  const environment = useContext(LevelEnvironment);
  if (!environment) {
    throw new Error(
      "useEffectCallback reads the environment of its page's module: render the component through Efkit",
    );
  }
  return (...args) => runAnswered(environment, () => fn(...args)) as Promise<Answered<Result>>;
}
