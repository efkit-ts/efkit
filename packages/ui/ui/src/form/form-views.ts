import type { Schema } from "effect";
import type { Validation } from "effect/ui";
import type { Store, WritableStore } from "../store/types.js";
import type { FieldEntry, ScopeEntry, ScopeSpec } from "./form-runtime-types.js";
import type {
  AsArrayOptions,
  Field,
  FieldError,
  FormArrayField,
  FormContextOptions,
  FormErrorValue,
  FormItemScope,
  FormPatch,
  FormPointer,
  FormRejectErrors,
  FormSchema,
  FormScope,
  FormState,
  FormValues,
  RemovedRow,
} from "./types.js";
import { createStore } from "../store/store.js";
import { createFormField } from "./form-field.js";
import { formSchema } from "./form-schema.js";
import { formStateHelpers } from "./form-state-helpers.js";
import { formValues } from "./form-values.js";

const {
  collectArrayPointers,
  collectRejectEntries,
  matchesScope,
  normalizeFields,
  pointerInScope,
  rowInScope,
  scopeValuesOf,
} = formStateHelpers;

export interface FormViewsHost<S extends FormSchema> {
  readonly effectSchema: Schema.Top | undefined;
  readonly values: () => unknown;
  readonly resolvedInitial: () => unknown;
  readonly edited: () => string[];
  readonly submitted: () => boolean;
  readonly removed: () => string[];
  readonly appended: () => string[];
  readonly rejected: () => ReadonlyMap<string, readonly string[]>;
  readonly pointerOrder: () => readonly string[];
  readonly rootStore: () => Store<FormState<FormValues<S>>>;
  readonly derivedField: (pointer: string) => Validation.Field<unknown>;
  readonly registerPointer: (pointer: string) => void;
  readonly collectErrors: (pointers: readonly string[]) => FieldError[];
  readonly isRemovedPointer: (pointer: string) => boolean;
  readonly validateScope: (spec: ScopeSpec) => boolean;
  readonly validateField: (path: string) => boolean;
  readonly setValue: (path: string, value: unknown) => void;
  readonly rejectField: (path: string, errors: FormErrorValue) => void;
  readonly applyRejectEntries: (entries: ReadonlyMap<string, readonly string[]>) => void;
  readonly appendRow: (path: string, value: unknown) => void;
  readonly removeRow: (path: string, index: number) => void;
  readonly restoreRow: (path: string, index: number) => void;
  readonly swapRows: (path: string, a: number, b: number) => void;
}

/** Scope views, array fields and field bindings for one form instance. */
export function createFormViews<S extends FormSchema>(host: FormViewsHost<S>) {
  const fields = new Map<string, FieldEntry>();
  const scopeEntries: ScopeEntry[] = [];
  const scopeCache = new Map<string, FormScope<S>>();
  const arrayFields = new Map<string, FormArrayField<unknown, FormSchema>>();
  const itemScopes = new Map<string, FormItemScope<S>>();
  let rootScope: FormScope<S> | undefined;

  function scopeValues(spec: ScopeSpec): unknown {
    return scopeValuesOf(host.values(), spec);
  }

  function scopeInitialValues(spec: ScopeSpec): unknown {
    return scopeValuesOf(host.resolvedInitial(), spec);
  }

  function buildScopeState(spec: ScopeSpec): FormState<FormValues<S>> {
    const rejected = host.rejected();
    const rejectedEntries = [...rejected].filter(([pointer]) => matchesScope(pointer, spec));
    const errors = host.collectErrors(
      host.pointerOrder().filter((pointer) => matchesScope(pointer, spec)),
    );
    return {
      values: scopeValues(spec) as never,
      edited: host.edited().filter((pointer) => matchesScope(pointer, spec)) as never,
      submitted: host.submitted(),
      rejected: Object.fromEntries(rejectedEntries) as never,
      removed: host.removed().filter((row) => rowInScope(row, spec)) as never,
      errors,
    };
  }

  function removedRowsForScope(spec: ScopeSpec): ReadonlyArray<RemovedRow> {
    const values = host.values();
    return host
      .removed()
      .filter((row) => rowInScope(row, spec))
      .map((row) => ({ path: row, value: formValues.getPointer(values, row) }));
  }

  function patchForScope(spec: ScopeSpec): FormPatch {
    const result: { removed: RemovedRow[]; appended: RemovedRow[]; changed: RemovedRow[] } = {
      removed: [],
      appended: [],
      changed: [],
    };
    const values = host.values();
    const resolvedInitial = host.resolvedInitial();
    const arrayPointers = new Set([
      ...collectArrayPointers(values),
      ...collectArrayPointers(resolvedInitial),
    ]);
    const removedSet = new Set(host.removed());
    const appendedSet = new Set(host.appended());
    for (const arrayPath of arrayPointers) {
      const inScope =
        spec.kind === "all"
          ? true
          : spec.kind === "fields"
            ? spec.fields.some(
                (field) =>
                  formValues.isUnder(arrayPath, field) || formValues.isUnder(field, arrayPath),
              )
            : formValues.isUnder(arrayPath, spec.path) || formValues.isUnder(spec.path, arrayPath);
      if (!inScope) {
        continue;
      }
      const current = formValues.getPointer(values, arrayPath);
      const initial = formValues.getPointer(resolvedInitial, arrayPath);
      const currentRows = Array.isArray(current) ? current : [];
      const initialRows = Array.isArray(initial) ? initial : [];
      currentRows.forEach((rowValue, index) => {
        const rowPath = `${arrayPath}/${index}`;
        if (removedSet.has(rowPath)) {
          result.removed.push({ path: rowPath, value: rowValue });
        } else if (appendedSet.has(rowPath) || index >= initialRows.length) {
          result.appended.push({ path: rowPath, value: rowValue });
        } else if (!formValues.equal(rowValue, initialRows[index])) {
          result.changed.push({ path: rowPath, value: rowValue });
        }
      });
    }
    return result;
  }

  function isPointerEdited(pointer: string): boolean {
    return host.edited().some((editedPointer) => formValues.overlaps(editedPointer, pointer));
  }

  function isPointerDirty(pointer: string): boolean {
    return !formValues.equal(
      formValues.getPointer(host.values(), pointer),
      formValues.getPointer(host.resolvedInitial(), pointer),
    );
  }

  function isArrayPointer(path: string): boolean {
    if (host.effectSchema && formSchema.isArrayAt(host.effectSchema, path)) {
      return true;
    }
    return Array.isArray(formValues.getPointer(host.values(), path));
  }

  function getOrCreateFieldBase(path: string): Field<unknown> {
    formValues.parsePointer(path);
    const existing = fields.get(path);
    if (existing) {
      return existing.binding;
    }
    host.registerPointer(path);
    const initialField = host.derivedField(path);
    const store = createStore<Validation.Field<unknown>>(initialField);
    const binding = createFormField<unknown>(path, store, {
      read: (pointer) => host.derivedField(pointer),
      setValue: (pointer, value) => host.setValue(pointer, value),
      validate: (pointer) => host.validateField(pointer),
      reject: (pointer, errors) => host.rejectField(pointer, errors),
      edited: (pointer) => isPointerEdited(pointer),
      dirty: (pointer) => isPointerDirty(pointer),
    });
    fields.set(path, { store, last: initialField, binding });
    return binding;
  }

  function getOrCreateArrayField(path: string): FormArrayField<unknown, FormSchema> {
    formValues.parsePointer(path);
    const cached = arrayFields.get(path);
    if (cached) {
      return cached;
    }
    const base = getOrCreateFieldBase(path);
    const arrayField = {
      ...base,
      path,
      at: (index: number): FormItemScope<S> => {
        if (!Number.isInteger(index) || index < 0) {
          throw new RangeError(`Invalid array index: ${index}`);
        }
        return getOrCreateItemScope(`${path}/${index}`);
      },
      items: (options?: AsArrayOptions): ReadonlyArray<FormItemScope<S>> => {
        const current = formValues.getPointer(host.values(), path);
        if (!Array.isArray(current)) {
          return [];
        }
        const result: FormItemScope<S>[] = [];
        current.forEach((_, index) => {
          const rowPath = `${path}/${index}`;
          if (options?.includeRemoved === true || !host.isRemovedPointer(rowPath)) {
            result.push(getOrCreateItemScope(rowPath));
          }
        });
        return result;
      },
      append: (value: unknown) => host.appendRow(path, value),
      remove: (index: number) => host.removeRow(path, index),
      restore: (index: number) => host.restoreRow(path, index),
      swap: (a: number, b: number) => host.swapRows(path, a, b),
      removed: () => removedRowsForScope({ kind: "array", path }),
    } as unknown as FormArrayField<unknown, FormSchema>;
    arrayFields.set(path, arrayField);
    const entry = fields.get(path);
    if (entry) {
      fields.set(path, { ...entry, binding: arrayField as unknown as Field<unknown> });
    }
    return arrayField;
  }

  function getOrCreateField<A>(path: string): Field<A> {
    return (
      isArrayPointer(path) ? getOrCreateArrayField(path) : getOrCreateFieldBase(path)
    ) as Field<A>;
  }

  function getOrCreateItemScope(rowPath: string): FormItemScope<S> {
    const cached = itemScopes.get(rowPath);
    if (cached) {
      return cached;
    }
    const tokens = formValues.parsePointer(rowPath);
    const index = Number(tokens[tokens.length - 1]);
    const spec: ScopeSpec = { kind: "item", path: rowPath };
    const base = createScopeView(spec);
    const itemScope = {
      ...base,
      index,
      get removed(): boolean {
        return host.isRemovedPointer(rowPath);
      },
    } as FormItemScope<S>;
    itemScopes.set(rowPath, itemScope);
    return itemScope;
  }

  function createScopeView(spec: ScopeSpec): FormScope<S> {
    const store =
      spec.kind === "all"
        ? undefined
        : createStore<FormState<FormValues<S>>>(buildScopeState(spec));
    if (store) {
      scopeEntries.push({
        spec,
        store: store as WritableStore<FormState<unknown>>,
        last: store.get(),
      });
    }
    const rootStore = host.rootStore();
    const read = (): FormState<FormValues<S>> => (store ? store.get() : rootStore.get());
    const subscribe = (reader: (value: FormState<FormValues<S>>) => void): (() => void) =>
      store ? store.subscribe(reader) : rootStore.subscribe(reader);
    const scope = {
      get: read,
      subscribe,
      values: () => scopeValues(spec) as never,
      errors: () => read().errors,
      edited: () => host.edited().some((pointer) => pointerInScope(pointer, spec)),
      dirty: () => !formValues.equal(scopeValues(spec), scopeInitialValues(spec)),
      submitted: () => host.submitted(),
      validate: () => host.validateScope(spec),
      removed: () => removedRowsForScope(spec),
      patch: () => patchForScope(spec),
      field: (path: FormPointer<FormValues<S>>) => {
        if (!matchesScope(path, spec)) {
          throw new Error(`Field ${path} is outside this form context`);
        }
        return getOrCreateField(path);
      },
      array: (path: FormPointer<FormValues<S>>) => {
        if (!matchesScope(path, spec)) {
          throw new Error(`Array ${path} is outside this form context`);
        }
        return getOrCreateArrayField(path);
      },
      setValue: (path: FormPointer<FormValues<S>>, value: never) => host.setValue(path, value),
      reject: (errors: FormRejectErrors<FormValues<S>>) => {
        const entries = new Map<string, string[]>();
        collectRejectEntries(errors, "", entries);
        const filtered = new Map<string, string[]>();
        for (const [path, list] of entries) {
          if (matchesScope(path, spec)) {
            filtered.set(path, list);
          }
        }
        host.applyRejectEntries(filtered);
      },
      rejectField: (path: FormPointer<FormValues<S>>, errors: FormErrorValue) => {
        if (matchesScope(path, spec)) {
          host.rejectField(path, errors);
        }
      },
    } as unknown as FormScope<S>;
    return scope;
  }

  function scopeFor(options?: FormContextOptions<S>): FormScope<S> {
    if (!options || options.fields === undefined) {
      rootScope ??= createScopeView({ kind: "all" });
      return rootScope;
    }
    const fields = normalizeFields(options.fields);
    const key = fields.join("\0");
    const cached = scopeCache.get(key);
    if (cached) {
      return cached;
    }
    const scope = createScopeView({ kind: "fields", fields });
    scopeCache.set(key, scope);
    return scope;
  }

  function refreshScopes(): void {
    for (const entry of scopeEntries) {
      const next = buildScopeState(entry.spec) as unknown as FormState<FormValues<any>>;
      if (!formValues.equal(entry.last, next)) {
        entry.last = next;
        entry.store.set(next);
      }
    }
  }

  return {
    fields,
    getOrCreateField,
    getOrCreateArrayField,
    scopeFor,
    refreshScopes,
    removedRowsForScope,
    patchForScope,
  };
}
