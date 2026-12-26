import type { Validation } from "effect/ui";

/** Internal per-field validation declaration derived from the schema. */
export interface FormFieldSpec {
  readonly required?: string | undefined;
  readonly rules?: ReadonlyArray<Validation.Rule<unknown, unknown>> | undefined;
  readonly isEmpty: (value: unknown) => boolean;
}
