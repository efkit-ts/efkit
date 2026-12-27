import { defineProperty } from "../services/define-property.js";
import { ServerActionsController } from "./server-actions-controller.js";

type ActionClass = Parameters<ServerActionsController["dispatcher"]>[0];
type Send = Parameters<ServerActionsController["dispatcher"]>[1];

/** A property decorator that gives the field the server dispatcher for an action. */
export function useDispatcher<A extends ActionClass>(action: A, send?: Send) {
  return (_value: undefined, context: ClassFieldDecoratorContext): void => {
    defineProperty(context, (host) => {
      const controller = new ServerActionsController(host);
      return () => controller.dispatcher(action, send);
    });
  };
}
