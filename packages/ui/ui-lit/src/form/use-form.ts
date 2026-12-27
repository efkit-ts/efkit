import type { Form, FormContext, FormSchema, UseFormOptions } from "@efkit/ui/form";
import { hookRuntime } from "@efkit/ui-platform-lit/hooks";
import { FormController } from "./form-controller.js";

/** Creates and publishes the form instance for `token` once per component, and subscribes it. */
export function useForm<S extends FormSchema>(
  token: FormContext<S>,
  options: UseFormOptions<S>,
): Form<S> {
  const controller = hookRuntime.controller(
    (host, context) => new FormController<S>(host, context),
  );
  return controller.configure(token, options);
}
