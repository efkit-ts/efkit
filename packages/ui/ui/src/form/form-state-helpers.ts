import type { Validation } from "effect/ui";
import type { ScopeSpec } from "./form-runtime-types.js";
import type { FormErrorValue, FormPointer, FormSchema, FormValues } from "./types.js";
import { formValues } from "./form-values.js";

function addUnique(list: string[], value: string): boolean {
  if (list.includes(value)) {
    return false;
  }
  list.push(value);
  return true;
}

function fieldEqual(left: Validation.Field<unknown>, right: Validation.Field<unknown>): boolean {
  if (
    left._tag !== right._tag ||
    left.empty !== right.empty ||
    left.required !== right.required ||
    !formValues.equal(left.value, right.value)
  ) {
    return false;
  }
  if (left._tag === "Invalid" && right._tag === "Invalid") {
    return formValues.equal(left.errors, right.errors);
  }
  return true;
}

function normalizeErrors(value: FormErrorValue | undefined): string[] | undefined {
  if (value === undefined) {
    return undefined;
  }
  return typeof value === "string" ? [value] : [...value];
}

function isErrorMessages(value: unknown): boolean {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function collectRejectEntries(
  value: unknown,
  pointer: string,
  entries: Map<string, string[]>,
): void {
  if (value === undefined) {
    return;
  }
  if (typeof value === "string") {
    entries.set(pointer, [value]);
    return;
  }
  if (Array.isArray(value)) {
    if (isErrorMessages(value)) {
      entries.set(pointer, [...(value as string[])]);
      return;
    }
    value.forEach((item, index) => collectRejectEntries(item, `${pointer}/${index}`, entries));
    return;
  }
  if (formValues.isPlainObject(value)) {
    for (const [key, item] of Object.entries(value)) {
      collectRejectEntries(item, `${pointer}${formValues.formatPointer([key])}`, entries);
    }
  }
}

function mergeValuesPatch(current: unknown, patch: unknown): unknown {
  if (formValues.isPlainObject(patch)) {
    const base = formValues.isPlainObject(current) ? current : {};
    const result: Record<string, unknown> = { ...base };
    for (const [key, value] of Object.entries(patch)) {
      result[key] =
        value !== undefined && formValues.isPlainObject(value)
          ? mergeValuesPatch(base[key], value)
          : formValues.clone(value);
    }
    return result;
  }
  return formValues.clone(patch);
}

function collectArrayPatchPointers(value: unknown, pointer: string, found: Set<string>): void {
  if (Array.isArray(value)) {
    found.add(pointer);
    return;
  }
  if (formValues.isPlainObject(value)) {
    for (const [key, item] of Object.entries(value)) {
      collectArrayPatchPointers(item, `${pointer}${formValues.formatPointer([key])}`, found);
    }
  }
}

function matchesScope(pointer: string, spec: ScopeSpec): boolean {
  switch (spec.kind) {
    case "all":
      return true;
    case "fields":
      return spec.fields.some((field) => formValues.isUnder(pointer, field));
    case "array":
    case "item":
      return formValues.isUnder(pointer, spec.path);
  }
}

function rowInScope(row: string, spec: ScopeSpec): boolean {
  switch (spec.kind) {
    case "all":
      return true;
    case "fields":
      return spec.fields.some(
        (field) => formValues.isUnder(row, field) || formValues.isUnder(field, row),
      );
    case "array":
    case "item":
      return formValues.isUnder(row, spec.path) || formValues.isUnder(spec.path, row);
  }
}

function pointerInScope(pointer: string, spec: ScopeSpec): boolean {
  switch (spec.kind) {
    case "all":
      return true;
    case "fields":
      return spec.fields.some((field) => formValues.overlaps(pointer, field));
    case "array":
    case "item":
      return formValues.overlaps(pointer, spec.path);
  }
}

function scopeValuesOf(root: unknown, spec: ScopeSpec): unknown {
  switch (spec.kind) {
    case "all":
      return root;
    case "fields":
      return formValues.subset(root, spec.fields);
    case "array": {
      const value = formValues.getPointer(root, spec.path);
      return Array.isArray(value) ? value : [];
    }
    case "item":
      return formValues.getPointer(root, spec.path);
  }
}

function collectArrayPointers(root: unknown): string[] {
  const found: string[] = [];
  const visit = (node: unknown, pointer: string): void => {
    if (Array.isArray(node)) {
      found.push(pointer);
      node.forEach((item, index) => visit(item, `${pointer}/${index}`));
      return;
    }
    if (formValues.isPlainObject(node)) {
      for (const [key, item] of Object.entries(node)) {
        visit(item, `${pointer}${formValues.formatPointer([key])}`);
      }
    }
  };
  visit(root, "");
  return found;
}

function normalizeFields<S extends FormSchema>(
  fields: readonly FormPointer<FormValues<S>>[],
): readonly string[] {
  const unique = [...new Set(fields as readonly string[])];
  for (const pointer of unique) {
    formValues.parsePointer(pointer);
  }
  return unique
    .filter(
      (pointer) => !unique.some((other) => other !== pointer && formValues.isUnder(pointer, other)),
    )
    .sort();
}

/** Pure state, rejection and scope helpers shared by the form runtime modules. */
export const formStateHelpers = {
  addUnique,
  fieldEqual,
  normalizeErrors,
  collectRejectEntries,
  mergeValuesPatch,
  collectArrayPatchPointers,
  matchesScope,
  rowInScope,
  pointerInScope,
  scopeValuesOf,
  collectArrayPointers,
  normalizeFields,
} as const;
