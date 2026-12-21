import { Effect } from "effect";
import type { FormInvalid } from "../errors/form-invalid.js";
import type {
  Form,
  FormContext,
  FormOptions,
  FormOutput,
  FormSchema,
  FormValues,
  UseFormOptions,
} from "../types/form.js";
import { FormNotReady } from "../errors/form-not-ready.js";
import { formEffect } from "../lib/form-effect.js";
import { formSchema } from "../lib/form-schema.js";
import { createFormInstance, type FormTokenInternal } from "./form-instance.js";
import { createStore } from "./store.js";

/** Creates a form token: its schema, options and active instance store, shared by one live form. */
export function createForm<S extends FormSchema>(
  schema: S,
  options: FormOptions<S> = {},
): FormContext<S> {
  const normalized = formSchema.normalize(schema);
  const store = createStore<Form<S> | undefined>(undefined);
  const token: FormTokenInternal<S> &
    FormContext<S> & {
      get: () => Form<S> | undefined;
      subscribe: (reader: (value: Form<S> | undefined) => void) => () => void;
    } = {
    schema,
    standard: normalized.standard,
    effectSchema: normalized.effect,
    options,
    store,
    fieldSpecs: new Map(),
    validations: new Map(),
    schemaPointers: formSchema.leafPointers(normalized.effect),
    get: () => store.get(),
    subscribe: (reader) => store.subscribe(reader),
    submitted: formEffect(
      Effect.suspend<FormOutput<S>, FormInvalid<FormValues<S>> | FormNotReady, never>(() => {
        const active = store.get();
        if (!active) {
          return Effect.fail(
            new FormNotReady({ message: "No active form instance for this token" }),
          );
        }
        return active.parse() as Effect.Effect<
          FormOutput<S>,
          FormInvalid<FormValues<S>> | FormNotReady
        >;
      }),
    ),
    create: (useOptions: UseFormOptions<S>) => {
      const instance = createFormInstance<S>(token, useOptions);
      store.set(instance);
      return instance;
    },
  };
  return token as unknown as FormContext<S>;
}
