import type { Form, FormChecks, FormContext, FormSchema, UseFormOptions } from "@efkit/ui/form";
import type { Store } from "@efkit/ui/store";
import { LevelEnvironment } from "@efkit/ui-platform-react/environment";
import { useContext, useRef } from "react";
import { useStore } from "../services/use-store.js";
import { wrapChecks, type FormCheck } from "./form-checks.js";

/**
 * Creates and publishes the form instance for `token` once per component, subscribes the
 * component to the form, and returns the form-level instance.
 */
export function useForm<S extends FormSchema>(
  token: FormContext<S>,
  options: UseFormOptions<S>,
): Form<S> {
  const environment = useContext(LevelEnvironment);
  const checks = useRef<Record<string, FormCheck>>({});
  wrapChecks(checks.current, options?.checks, environment);
  if (!options || options.initialValues === undefined) {
    throw new Error("A form needs initial values: pass initialValues to useForm or create");
  }
  const created = useRef<{ readonly token: FormContext<S>; readonly form: Form<S> } | undefined>(
    undefined,
  );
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
