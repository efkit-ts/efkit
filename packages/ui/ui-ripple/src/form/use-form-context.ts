import type { Form, FormContext, FormContextOptions, FormSchema, FormScope } from "@efkit/ui/form";
import type { Store } from "@efkit/ui/store";
import { useStore } from "../services/use-store.js";
import { reactiveProxy } from "./reactive-proxy.js";

/** Resolves the active form's cached sub-context for the selected fields, without a provider. */
export function useFormContext<S extends FormSchema>(
  token: FormContext<S>,
  options?: FormContextOptions<S>,
): FormScope<S> {
  const active = useStore(token as unknown as Store<Form<S> | undefined>);
  const form = active.value;
  if (!form) {
    throw new Error("useFormContext needs useForm to publish an instance for this token");
  }
  const scope = (form as unknown as { scope(options?: FormContextOptions<S>): FormScope<S> }).scope(
    options,
  );
  const state = useStore(scope as unknown as Store<FormScope<S>>);
  return reactiveProxy(scope, state);
}
