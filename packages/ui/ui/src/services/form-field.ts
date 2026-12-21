import type { Validation } from "effect/ui";
import type { Field, FileOptions, FormErrorValue, RadioOptions } from "../types/form.js";
import type { Store } from "../types/store.js";
import { getFieldProps } from "./field-props.js";

/** What a field binding needs from its form instance. */
export interface FormFieldHost {
  readonly read: (path: string) => Validation.Field<unknown>;
  readonly setValue: (path: string, value: unknown) => void;
  readonly validate: (path: string) => boolean;
  readonly reject: (path: string, errors: FormErrorValue) => void;
  readonly edited: (path: string) => boolean;
  readonly dirty: (path: string) => boolean;
}

/** Creates the cached binding for one field pointer. */
export function createFormField<A>(
  path: string,
  store: Store<Validation.Field<A>>,
  host: FormFieldHost,
): Field<A> {
  const field = {
    name: path,
    get: () => store.get(),
    subscribe: (reader: (value: Validation.Field<A>) => void) => store.subscribe(reader),
    value: () => host.read(path).value as A,
    errors: () => {
      const state = host.read(path);
      return state._tag === "Invalid" ? [...state.errors] : [];
    },
    edited: () => host.edited(path),
    dirty: () => host.dirty(path),
    setValue: (value: A) => host.setValue(path, value),
    reject: (errors: FormErrorValue) => host.reject(path, errors),
    validate: () => host.validate(path),
    getProps: (kind?: string, options?: RadioOptions | FileOptions) =>
      getFieldProps(path, () => host.read(path).value, host.setValue, host.validate, kind, options),
  };
  return field as unknown as Field<A>;
}
