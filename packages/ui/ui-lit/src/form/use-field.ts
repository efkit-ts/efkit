import type {
  FormContext,
  FormPointer,
  FormSchema,
  FormValues,
  PointerValue,
} from "@efkit/ui/form";
import type { Validation } from "effect/ui";
import { defineProperty } from "@efkit/ui-platform-lit/controllers";
import { FieldController } from "./field-controller.js";

/** A property decorator that exposes one field of the active form for a token. */
export function useField<S extends FormSchema, P extends FormPointer<FormValues<S>>>(
  token: FormContext<S>,
  path: P,
) {
  return (_value: undefined, context: ClassFieldDecoratorContext): void => {
    defineProperty(context, (host) => {
      const controller = new FieldController(host, token, path);
      return () => controller.value as Validation.Field<PointerValue<FormValues<S>, P>>;
    });
  };
}
