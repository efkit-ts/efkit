import type { SseService } from "@efkit/ui/sse";
import { defineProperty } from "@efkit/ui-platform-lit/controllers";
import { SseController } from "./sse-controller.js";

/** A property decorator that exposes an SSE client's status and controls. */
export function useSse(token: SseService) {
  return (_value: undefined, context: ClassFieldDecoratorContext): void => {
    defineProperty(context, (host) => {
      const controller = new SseController(host, token);
      return () => controller;
    });
  };
}
