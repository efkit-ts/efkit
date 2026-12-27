import type { Route, Router } from "@efkit/ui-platform/router";
import { defineProperty } from "../services/define-property.js";
import { RouterController } from "../services/router-controller.js";

/** A property decorator that gives the field the router of the component's page. */
export function useRouter() {
  return (_value: undefined, context: ClassFieldDecoratorContext): void => {
    defineProperty(context, (host) => {
      const controller = new RouterController(host);
      return () => controller.router as Router<Route>;
    });
  };
}
