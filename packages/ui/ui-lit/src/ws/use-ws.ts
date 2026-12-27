import type { WsService } from "@efkit/ui/ws";
import { defineProperty } from "@efkit/ui-platform-lit/controllers";
import { WsController } from "./ws-controller.js";

/** A property decorator that exposes a WebSocket client's state and controls. */
export function useWs(token: WsService) {
  return (_value: undefined, context: ClassFieldDecoratorContext): void => {
    defineProperty(context, (host) => {
      const controller = new WsController(host, token);
      return () => controller;
    });
  };
}
