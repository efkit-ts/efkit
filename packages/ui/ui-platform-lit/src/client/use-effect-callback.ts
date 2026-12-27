import type { Work } from "@efkit/ui-platform";
import { defineProperty } from "../services/define-property.js";
import { ServerActionsController } from "./server-actions-controller.js";

/** A property decorator that gives the field a callable running an Effect in the page environment. */
export function useEffectCallback<Arguments extends readonly unknown[], Result>(
  fn: (...args: Arguments) => Work<Result>,
) {
  return (_value: undefined, context: ClassFieldDecoratorContext): void => {
    defineProperty(context, (host) => {
      const controller = new ServerActionsController(host);
      return () => controller.effectCallback(fn);
    });
  };
}
