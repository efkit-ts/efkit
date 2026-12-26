import type { Validation } from "effect/ui";
import type { WritableStore } from "../store/types.js";
import type { Field, FormState, FormValues } from "./types.js";

export type ScopeSpec =
  | { readonly kind: "all" }
  | { readonly kind: "fields"; readonly fields: readonly string[] }
  | { readonly kind: "array"; readonly path: string }
  | { readonly kind: "item"; readonly path: string };

export interface FieldEntry {
  readonly store: WritableStore<Validation.Field<unknown>>;
  last: Validation.Field<unknown>;
  readonly binding: Field<unknown>;
}

export interface ScopeEntry {
  readonly spec: ScopeSpec;
  readonly store: WritableStore<FormState<FormValues<any>>>;
  last: FormState<FormValues<any>>;
}
