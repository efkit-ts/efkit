import { Schema } from "effect";
import type { FormErrors } from "../types/form.js";

class FormInvalidBase extends Schema.TaggedError<FormInvalidBase>()("FormInvalid", {
  message: Schema.String,
  values: Schema.Any,
  errors: Schema.Any,
}) {}

/** The tagged error `parse()` fails with when fields or the schema reject the values. */
export type FormInvalid<Values = unknown> = Omit<FormInvalidBase, "values" | "errors"> & {
  readonly values: Values;
  readonly errors: FormErrors;
};

/** Constructor for the tagged `FormInvalid` error. */
export const FormInvalid = FormInvalidBase as unknown as {
  new <Values = unknown>(args: {
    readonly message: string;
    readonly values: Values;
    readonly errors: FormErrors;
  }): FormInvalid<Values>;
};
