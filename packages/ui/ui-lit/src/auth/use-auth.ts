import type { AuthServiceToken } from "@efkit/ui/oidc-client";
import { defineProperty } from "@efkit/ui-platform-lit/controllers";
import { AuthController } from "./auth-controller.js";

/** A property decorator that exposes the auth state and actions for a token. */
export function useAuth(token?: AuthServiceToken) {
  return (_value: undefined, context: ClassFieldDecoratorContext): void => {
    defineProperty(context, (host) => {
      const controller = new AuthController(host, token);
      return () => controller;
    });
  };
}
