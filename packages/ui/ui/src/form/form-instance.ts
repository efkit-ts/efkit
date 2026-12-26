import type { Schema, StandardSchema } from "effect";
import { Validation } from "effect/ui";
import type { WritableStore } from "../store/types.js";
import type { ScopeSpec } from "./form-runtime-types.js";
import type { FormFieldSpec } from "./internal-types.js";
import type {
  Field,
  FieldError,
  Form,
  FormArrayField,
  FormContextOptions,
  FormErrorValue,
  FormPatch,
  FormPointer,
  FormRejectErrors,
  FormSchema,
  FormScope,
  FormState,
  FormValues,
  FormValuesPatch,
  RemovedRow,
  UseFormOptions,
} from "./types.js";
import { createStore } from "../store/store.js";
import { createFormChecks, type FormCheck } from "./form-checks.js";
import { createFormParse } from "./form-parse.js";
import { formSchema } from "./form-schema.js";
import { formStateHelpers } from "./form-state-helpers.js";
import { formValues } from "./form-values.js";
import { createFormViews } from "./form-views.js";

/** Internal token state shared with the form instance. */
export interface FormTokenInternal<S extends FormSchema> {
  readonly schema: S;
  readonly standard: StandardSchema.StandardSchemaV1<unknown, unknown>;
  readonly effectSchema: Schema.Top | undefined;
  readonly options: import("./types.js").FormOptions<S>;
  readonly store: WritableStore<Form<S> | undefined>;
  readonly fieldSpecs: Map<string, FormFieldSpec>;
  readonly validations: Map<string, AnyValidation>;
  readonly schemaPointers: readonly string[];
}

type AnyValidation = Validation.Validation<{ readonly [name: string]: Schema.Top }>;

/** Creates one renderer-neutral form instance for a token. */
export function createFormInstance<S extends FormSchema>(
  token: FormTokenInternal<S>,
  useOptions: UseFormOptions<S>,
): Form<S> {
  if (!useOptions || useOptions.initialValues === undefined) {
    throw new Error("A form needs initial values: pass initialValues to useForm or create");
  }
  const initial = useOptions.initialValues;
  const checksMap: Record<string, FormCheck | undefined> = (useOptions.checks ?? {}) as Record<
    string,
    FormCheck | undefined
  >;
  const {
    addUnique,
    fieldEqual,
    normalizeErrors,
    collectRejectEntries,
    mergeValuesPatch,
    collectArrayPatchPointers,
    matchesScope,
  } = formStateHelpers;

  let resolvedInitial: unknown = formValues.clone(initial);
  let values: unknown = formValues.clone(resolvedInitial);
  let edited: string[] = [];
  let tried: string[] = [];
  let rejected = new Map<string, readonly string[]>();
  let submitted = false;
  let removed: string[] = [];
  let appended: string[] = [];

  const pointerOrder: string[] = [];
  const seenPointers = new Set<string>();
  const dirtyFields = new Set<string>();
  const derivedFields = new Map<string, Validation.Field<unknown>>();
  let views!: ReturnType<typeof createFormViews<S>>;

  const checks = createFormChecks({
    checks: checksMap,
    values: () => values,
    isRemoved: isRemovedPointer,
    passesSync,
    refresh: (pointer) => refresh([pointer]),
  });

  function registerPointer(pointer: string): void {
    if (!seenPointers.has(pointer)) {
      seenPointers.add(pointer);
      pointerOrder.push(pointer);
      dirtyFields.add(pointer);
    }
  }

  function registerValuePointers(value: unknown, prefix: string): void {
    registerPointer(prefix);
    if (value === null || typeof value !== "object") {
      return;
    }
    for (const leaf of formValues.leafPointers(value)) {
      registerPointer(`${prefix}${leaf}`);
    }
  }

  for (const pointer of token.schemaPointers) {
    registerPointer(pointer);
  }
  for (const pointer of Object.keys(checksMap)) {
    registerPointer(pointer);
  }

  function fieldSpec(pointer: string): FormFieldSpec {
    let spec = token.fieldSpecs.get(pointer);
    if (!spec) {
      spec = formSchema.fieldSpec(token.effectSchema, pointer, token.options.errors === "all");
      token.fieldSpecs.set(pointer, spec);
    }
    return spec;
  }

  function fieldValidation(pointer: string): AnyValidation {
    let validation = token.validations.get(pointer);
    if (!validation) {
      const spec = fieldSpec(pointer);
      validation = Validation.make(
        {
          [pointer]: {
            ...(spec.required !== undefined && { required: spec.required }),
            ...(spec.rules !== undefined && { rules: spec.rules }),
            isEmpty: spec.isEmpty,
          },
        },
        {
          ...(token.options.mode !== undefined && { mode: token.options.mode }),
          ...(token.options.errors !== undefined && { errors: token.options.errors }),
        },
      ) as unknown as AnyValidation;
      token.validations.set(pointer, validation);
    }
    return validation;
  }

  function isRemovedPointer(pointer: string): boolean {
    if (pointer === "") {
      return false;
    }
    return removed.some((row) => formValues.isUnder(pointer, row));
  }

  function deriveField(pointer: string): Validation.Field<unknown> {
    const value = formValues.getPointer(values, pointer);
    const spec = fieldSpec(pointer);
    if (isRemovedPointer(pointer)) {
      return {
        _tag: "NotValidated",
        value,
        empty: spec.isEmpty(value),
        required: spec.required !== undefined,
      };
    }
    const validation = fieldValidation(pointer);
    const isEdited = edited.some((editedPointer) => formValues.overlaps(editedPointer, pointer));
    const isTried = tried.some((triedPointer) => formValues.overlaps(triedPointer, pointer));
    const synthetic = {
      values: { [pointer]: value },
      edited: isEdited ? [pointer] : [],
      touched: [],
      submitted: submitted || isTried,
      rejected: rejected.has(pointer) ? { [pointer]: rejected.get(pointer)! } : {},
    };
    const hasCheck = checks.has(pointer);
    const check = hasCheck ? checks.result(pointer) : undefined;
    const checkInput = check ? { [pointer]: check } : undefined;
    if (hasCheck) {
      synthetic.submitted = true;
    }
    const result = validation.validate(synthetic as never, checkInput as never);
    return result.fields[pointer] as Validation.Field<unknown>;
  }

  function derivedField(pointer: string): Validation.Field<unknown> {
    let field = derivedFields.get(pointer);
    if (!field) {
      field = deriveField(pointer);
      derivedFields.set(pointer, field);
    }
    return field;
  }

  function passesSync(pointer: string): boolean {
    const value = formValues.getPointer(values, pointer);
    const spec = fieldSpec(pointer);
    if (spec.isEmpty(value)) {
      return false;
    }
    const validation = fieldValidation(pointer);
    const synthetic = {
      values: { [pointer]: value },
      edited: [pointer],
      touched: [],
      submitted: true,
      rejected: {},
    };
    const field = validation.validate(synthetic as never).fields[
      pointer
    ] as Validation.Field<unknown>;
    return field._tag === "Valid";
  }

  function clearRejectedUnder(pointer: string): void {
    for (const key of rejected.keys()) {
      if (formValues.overlaps(key, pointer)) {
        rejected.delete(key);
      }
    }
  }

  function clearRemovedAndAppendedUnder(pointer: string): void {
    removed = removed.filter((row) => !formValues.isUnder(row, pointer));
    appended = appended.filter((row) => !formValues.isUnder(row, pointer));
  }

  function collectErrors(pointers: readonly string[]): FieldError[] {
    const errors: FieldError[] = [];
    for (const pointer of pointers) {
      if (isRemovedPointer(pointer)) {
        continue;
      }
      const field = derivedField(pointer);
      if (field._tag === "Invalid" && field.errors.length > 0) {
        errors.push({ path: pointer, errors: [...field.errors] });
      }
    }
    return errors;
  }

  function validatePointers(
    pointers: readonly string[],
    matchesCheck: (pointer: string) => boolean,
  ): boolean {
    for (const pointer of pointers) {
      addUnique(tried, pointer);
    }
    for (const checkPointer of Object.keys(checksMap)) {
      if (!isRemovedPointer(checkPointer) && matchesCheck(checkPointer)) {
        checks.start(checkPointer);
      }
    }
    refresh(pointers);
    return pointers.every((pointer) => {
      const field = derivedField(pointer);
      return field._tag !== "Invalid" && field._tag !== "Validating";
    });
  }

  function validateScope(spec: ScopeSpec): boolean {
    const pointers = pointerOrder.filter(
      (pointer) => matchesScope(pointer, spec) && !isRemovedPointer(pointer),
    );
    return validatePointers(pointers, (pointer) => matchesScope(pointer, spec));
  }

  function validateField(path: string): boolean {
    formValues.parsePointer(path);
    registerPointer(path);
    const pointers = pointerOrder.filter(
      (pointer) =>
        !isRemovedPointer(pointer) && (pointer === path || formValues.isUnder(pointer, path)),
    );
    return validatePointers(
      pointers,
      (pointer) => pointer === path || formValues.isUnder(pointer, path),
    );
  }

  function setValue(path: string, value: unknown): void {
    const tokens = formValues.parsePointer(path);
    const previous = formValues.getAt(values, tokens);
    if (formValues.equal(previous, value)) {
      return;
    }
    const nextValue = formValues.clone(value);
    values = formValues.setAt(values, tokens, nextValue);
    registerValuePointers(nextValue, path);
    addUnique(edited, path);
    clearRejectedUnder(path);
    if (Array.isArray(previous) || Array.isArray(value)) {
      clearRemovedAndAppendedUnder(path);
    }
    checks.syncChanged(path);
    refresh([path]);
  }

  function applyRejectEntries(entries: ReadonlyMap<string, readonly string[]>): void {
    const changed: string[] = [];
    for (const [path, list] of entries) {
      if (list.length === 0) {
        if (rejected.delete(path)) {
          changed.push(path);
        }
      } else {
        rejected.set(path, [...list]);
        registerPointer(path);
        changed.push(path);
      }
    }
    if (changed.length > 0) {
      refresh(changed);
    }
  }

  function rejectField(path: string, errors: FormErrorValue): void {
    const list = normalizeErrors(errors);
    if (list === undefined) {
      return;
    }
    applyRejectEntries(new Map([[path, list]]));
  }

  function reject(errors: FormRejectErrors<FormValues<S>>): void {
    const entries = new Map<string, string[]>();
    collectRejectEntries(errors, "", entries);
    applyRejectEntries(entries);
  }

  function setValues(patch: FormValuesPatch<FormValues<S>>): void {
    const next = mergeValuesPatch(values, patch);
    if (formValues.equal(values, next)) {
      return;
    }
    const changed = new Set(formValues.diffPointers(values, next));
    const patchArrays = new Set<string>();
    collectArrayPatchPointers(patch, "", patchArrays);
    for (const pointer of patchArrays) {
      if (
        !formValues.equal(
          formValues.getPointer(values, pointer),
          formValues.getPointer(next, pointer),
        )
      ) {
        changed.add(pointer);
      }
    }
    values = next;
    ensurePointersFromValues();
    const changedPointers = [...changed];
    for (const pointer of changedPointers) {
      clearRejectedUnder(pointer);
      clearRemovedAndAppendedUnder(pointer);
    }
    for (const checkPointer of Object.keys(checksMap)) {
      if (
        changedPointers.some((changedPointer) => formValues.overlaps(checkPointer, changedPointer))
      ) {
        checks.start(checkPointer);
      }
    }
    refresh(changedPointers);
  }

  function reset(nextValues?: FormValues<S>): void {
    if (nextValues !== undefined) {
      resolvedInitial = formValues.clone(nextValues);
    }
    values = formValues.clone(resolvedInitial);
    edited = [];
    tried = [];
    rejected = new Map();
    submitted = false;
    removed = [];
    appended = [];
    checks.reset();
    ensurePointersFromValues();
    refresh("all");
  }

  function appendRow(path: string, value: unknown): void {
    const current = formValues.getPointer(values, path);
    const list = Array.isArray(current) ? current : [];
    const nextValue = formValues.clone(value);
    values = formValues.setPointer(values, path, [...list, nextValue]);
    const rowPath = `${path}/${list.length}`;
    registerValuePointers(nextValue, rowPath);
    addUnique(appended, rowPath);
    checks.syncChanged(rowPath);
    refresh([path, rowPath]);
  }

  function assertRowIndex(path: string, index: number): number {
    if (!Number.isInteger(index) || index < 0) {
      throw new RangeError(`Invalid array index: ${index}`);
    }
    const current = formValues.getPointer(values, path);
    if (!Array.isArray(current) || index >= current.length) {
      throw new RangeError(`Array index ${index} is out of range at ${path}`);
    }
    return index;
  }

  function removeRow(path: string, index: number): void {
    assertRowIndex(path, index);
    const rowPath = `${path}/${index}`;
    if (removed.includes(rowPath)) {
      return;
    }
    removed = [...removed, rowPath];
    checks.cancelUnder(rowPath);
    refresh([path, rowPath]);
  }

  function restoreRow(path: string, index: number): void {
    assertRowIndex(path, index);
    const rowPath = `${path}/${index}`;
    if (!removed.includes(rowPath)) {
      return;
    }
    removed = removed.filter((row) => row !== rowPath);
    checks.syncChanged(rowPath);
    refresh([path, rowPath]);
  }

  function swapRows(path: string, a: number, b: number): void {
    const current = formValues.getPointer(values, path);
    assertRowIndex(path, a);
    assertRowIndex(path, b);
    if (a === b) {
      return;
    }
    const list = [...(Array.isArray(current) ? current : [])];
    const temporary = list[a];
    list[a] = list[b];
    list[b] = temporary;
    values = formValues.setPointer(values, path, list);
    const aPath = `${path}/${a}`;
    const bPath = `${path}/${b}`;
    const mapPointer = (pointer: string): string =>
      formValues.isUnder(pointer, aPath)
        ? `${bPath}${pointer.slice(aPath.length)}`
        : formValues.isUnder(pointer, bPath)
          ? `${aPath}${pointer.slice(bPath.length)}`
          : pointer;
    checks.moveRows(mapPointer, aPath, bPath);
    edited = edited.map(mapPointer);
    tried = tried.map(mapPointer);
    rejected = new Map(
      [...rejected].map(([pointer, errors]) => [mapPointer(pointer), errors] as const),
    );
    removed = removed.map(mapPointer);
    appended = appended.map(mapPointer);
    checks.syncChanged(aPath);
    checks.syncChanged(bPath);
    refresh([path, aPath, bPath]);
  }

  function scopeFor(options?: FormContextOptions<S>): FormScope<S> {
    return views.scopeFor(options);
  }

  function getOrCreateField<A>(path: string): Field<A> {
    return views.getOrCreateField<A>(path);
  }

  function getOrCreateArrayField(path: string): FormArrayField<unknown, FormSchema> {
    return views.getOrCreateArrayField(path);
  }

  function removedRowsForScope(spec: ScopeSpec): ReadonlyArray<RemovedRow> {
    return views.removedRowsForScope(spec);
  }

  function patchForScope(spec: ScopeSpec): FormPatch {
    return views.patchForScope(spec);
  }

  function ensurePointersFromValues(): void {
    for (const pointer of formValues.leafPointers(values)) {
      registerPointer(pointer);
    }
    for (const checkPointer of Object.keys(checksMap)) {
      registerPointer(checkPointer);
    }
  }

  function buildRootState(): FormState<FormValues<S>> {
    const errors = collectErrors(pointerOrder);
    return {
      values: values as never,
      edited: [...edited] as never,
      submitted,
      rejected: Object.fromEntries(rejected) as never,
      removed: [...removed] as never,
      errors,
    };
  }

  const emptyRoot = buildRootState();
  const rootStore = createStore<FormState<FormValues<S>>>(emptyRoot);
  let lastRootState = emptyRoot;
  views = createFormViews<S>({
    effectSchema: token.effectSchema,
    values: () => values,
    resolvedInitial: () => resolvedInitial,
    edited: () => edited,
    submitted: () => submitted,
    removed: () => removed,
    appended: () => appended,
    rejected: () => rejected,
    pointerOrder: () => pointerOrder,
    rootStore: () => rootStore,
    derivedField: (pointer) => derivedField(pointer),
    registerPointer: (pointer) => registerPointer(pointer),
    collectErrors: (pointers) => collectErrors(pointers),
    isRemovedPointer: (pointer) => isRemovedPointer(pointer),
    validateScope: (spec) => validateScope(spec),
    validateField: (path) => validateField(path),
    setValue: (path, value) => setValue(path, value),
    rejectField: (path, errors) => rejectField(path, errors),
    applyRejectEntries: (entries) => applyRejectEntries(entries),
    appendRow: (path, value) => appendRow(path, value),
    removeRow: (path, index) => removeRow(path, index),
    restoreRow: (path, index) => restoreRow(path, index),
    swapRows: (path, a, b) => swapRows(path, a, b),
  });
  const parser = createFormParse<S>({
    standard: token.standard,
    schemaPointers: token.schemaPointers,
    values: () => values,
    removed: () => removed,
    pointerOrder: () => pointerOrder,
    rejected,
    fieldsHas: (pointer) => views.fields.has(pointer),
    registerPointer: (pointer) => registerPointer(pointer),
    setSubmitted: () => {
      submitted = true;
    },
    addTried: (pointer) => {
      addUnique(tried, pointer);
    },
    startChecks: () => {
      for (const checkPointer of Object.keys(checksMap)) {
        if (!isRemovedPointer(checkPointer)) {
          checks.start(checkPointer);
        }
      }
    },
    pendingChecks: () => checks.pending(),
    refresh: () => refresh(),
    isRemovedPointer: (pointer) => isRemovedPointer(pointer),
    collectErrors: (pointers) => collectErrors(pointers),
  });

  function refresh(changes?: readonly string[] | "all"): void {
    if (changes === undefined || changes === "all") {
      for (const pointer of pointerOrder) {
        dirtyFields.add(pointer);
      }
    } else if (changes.length > 0) {
      for (const pointer of pointerOrder) {
        if (dirtyFields.has(pointer)) {
          continue;
        }
        for (const change of changes) {
          if (formValues.overlaps(pointer, change)) {
            dirtyFields.add(pointer);
            break;
          }
        }
      }
    }
    for (const pointer of dirtyFields) {
      if (!seenPointers.has(pointer)) {
        continue;
      }
      const next = deriveField(pointer);
      derivedFields.set(pointer, next);
      const entry = views.fields.get(pointer);
      if (entry && !fieldEqual(entry.last, next)) {
        entry.last = next;
        entry.store.set(next);
      }
    }
    dirtyFields.clear();
    const nextRoot = buildRootState();
    if (
      !Object.is(lastRootState.values, nextRoot.values) ||
      !formValues.equal(lastRootState, nextRoot)
    ) {
      lastRootState = nextRoot;
      rootStore.set(nextRoot);
    }
    views.refreshScopes();
  }

  const form = {
    get: () => rootStore.get(),
    subscribe: (reader: (value: FormState<FormValues<S>>) => void) => rootStore.subscribe(reader),
    scope: (options?: FormContextOptions<S>) => scopeFor(options),
    values: () => values as FormValues<S>,
    errors: () => rootStore.get().errors,
    edited: () => edited.length > 0,
    dirty: () => !formValues.equal(values, resolvedInitial),
    submitted: () => submitted,
    validate: () => validateScope({ kind: "all" }),
    removed: () => removedRowsForScope({ kind: "all" }),
    patch: () => patchForScope({ kind: "all" }),
    field: (path: FormPointer<FormValues<S>>) => getOrCreateField(path),
    array: (path: FormPointer<FormValues<S>>) => getOrCreateArrayField(path),
    setValue: (path: FormPointer<FormValues<S>>, value: never) => setValue(path, value),
    reject: (errors: FormRejectErrors<FormValues<S>>) => reject(errors),
    rejectField: (path: FormPointer<FormValues<S>>, errors: FormErrorValue) =>
      rejectField(path, errors),
    setValues: (next: FormValuesPatch<FormValues<S>>) => setValues(next),
    reset: (next?: FormValues<S>) => reset(next),
    parse: () => parser.parse(),
  } as unknown as Form<S>;

  ensurePointersFromValues();
  refresh("all");
  return form;
}
