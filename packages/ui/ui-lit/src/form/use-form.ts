import type { Form, FormContext, FormSchema, UseFormOptions } from "@efkit/ui/form";
import { defineProperty } from "@efkit/ui-platform-lit/controllers";
import { FormController } from "./form-controller.js";

/** A property decorator that creates and follows a form instance for a token. */
export function useForm<S extends FormSchema>(token: FormContext<S>, options: UseFormOptions<S>) {
  return (_value: undefined, context: ClassFieldDecoratorContext): void => {
    defineProperty(context, (host) => {
      const controller = new FormController<S>(host, token, options);
      return () => controller.form as Form<S>;
    });
  };
}
