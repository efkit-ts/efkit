import type { Environment } from "@efkit/ui-platform-ripple/environment";
import type { Form, FormChecks, FormContext, FormSchema, UseFormOptions } from "@efkit/ui/form";
import type { Store } from "@efkit/ui/store";
import { RippleUiEnvironment } from "@efkit/ui-platform-ripple/environment";
import { useStore } from "../services/use-store.js";
import { wrapChecks, type FormCheck } from "./form-checks.js";
import { reactiveProxy } from "./reactive-proxy.js";

/**
 * Creates and publishes the form instance for `token` once per component, subscribes the
 * component to the form, and returns the form-level instance.
 */
export function useForm<S extends FormSchema>(
  token: FormContext<S>,
  options: UseFormOptions<S>,
): Form<S> {
  const environment = RippleUiEnvironment.get() as Environment | undefined;
  if (!options || options.initialValues === undefined) {
    throw new Error("A form needs initial values: pass initialValues to useForm or create");
  }
  const checks: Record<string, FormCheck> = {};
  wrapChecks(checks, options?.checks, environment);
  const form = token.create({
    initialValues: options.initialValues,
    checks: checks as unknown as FormChecks<S>,
  });
  const state = useStore(form as unknown as Store<Form<S>>);
  return reactiveProxy(form, state);
}
