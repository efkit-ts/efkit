import type { Answered, Work } from "@efkit/ui-platform";
import { runAnswered } from "@efkit/ui-platform";
import { LitUiEnvironment } from "../services/lit-environment.js";

export function useServerAction<Arguments extends readonly unknown[], Result>(
  fn: (...args: Arguments) => Work<Result> | PromiseLike<Result>,
): (...args: Arguments) => Promise<Answered<Result>> {
  const environment = LitUiEnvironment.get();
  if (!environment) {
    throw new Error(
      "useServerAction reads the environment of its page's module: render the component through Efkit",
    );
  }
  return (...args) =>
    runAnswered(environment, () => fn(...args) as Work<Result>) as Promise<Answered<Result>>;
}
