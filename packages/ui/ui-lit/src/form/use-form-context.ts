import type { FormContext, FormContextOptions, FormSchema, FormScope } from "@efkit/ui/form";
import { defineProperty } from "@efkit/ui-platform-lit/controllers";
import { FormContextController } from "./form-context-controller.js";

/** A property decorator that exposes the active form's scope for a token. */
export function useFormContext<S extends FormSchema>(
  token: FormContext<S>,
  options?: FormContextOptions<S> | (() => FormContextOptions<S>),
) {
  return (_value: undefined, context: ClassFieldDecoratorContext): void => {
    defineProperty(context, (host) => {
      const controller = new FormContextController(host, token, options);
      return () => controller.value as FormScope<S>;
    });
  };
}
