import type { Work } from "@efkit/ui-platform";
import { defineProperty } from "../services/define-property.js";
import { ServerActionsController } from "./server-actions-controller.js";

/** A property decorator that gives the field a callable for a "use server" function. */
export function useServerAction<Arguments extends readonly unknown[], Result>(
  fn: (...args: Arguments) => Work<Result> | PromiseLike<Result>,
) {
  return (_value: undefined, context: ClassFieldDecoratorContext): void => {
    defineProperty(context, (host) => {
      const controller = new ServerActionsController(host);
      return () => controller.serverAction(fn);
    });
  };
}
