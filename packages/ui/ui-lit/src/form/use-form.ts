import type { Form, FormChecks, FormContext, FormSchema, UseFormOptions } from "@efkit/ui/form";
import type { Store } from "@efkit/ui/store";
import { LitUiEnvironment } from "@efkit/ui-platform-lit/environment";
import { hookRuntime } from "@efkit/ui-platform-lit/hooks";
import { useStore } from "../services/use-store.js";
import { wrapChecks, type FormCheck } from "./form-checks.js";

/** Creates and publishes the form instance for `token` once per component, and subscribes it. */
export function useForm<S extends FormSchema>(
  token: FormContext<S>,
  options: UseFormOptions<S>,
): Form<S> {
  const environment = LitUiEnvironment.get();
  const checks = hookRuntime.useRef<Record<string, FormCheck>>({});
  wrapChecks(checks.current, options?.checks, environment);
  if (!options || options.initialValues === undefined) {
    throw new Error("A form needs initial values: pass initialValues to useForm or create");
  }
  const created = hookRuntime.useRef<
    { readonly token: FormContext<S>; readonly form: Form<S> } | undefined
  >(undefined);
  if (!created.current || created.current.token !== token) {
    created.current = {
      token,
      form: token.create({
        initialValues: options.initialValues,
        checks: checks.current as unknown as FormChecks<S>,
      }),
    };
  }
  const form = created.current.form;
  useStore(form as unknown as Store<Form<S>>);
  return form;
}
