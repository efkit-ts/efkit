import type { Schema, StandardSchema } from "effect";
import { Cause, Context, Effect, Exit, Fiber, Result } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Validation } from "effect/ui";
import type { FormFieldSpec } from "../types/form-internal.js";
import type {
  AsArrayOptions,
  Field,
  FieldError,
  Form,
  FormArrayField,
  FormCheckResult,
  FormContextOptions,
  FormErrorValue,
  FormItemScope,
  FormOutput,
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
} from "../types/form.js";
import type { WritableStore } from "../types/store.js";
import { FormInvalid } from "../errors/form-invalid.js";
import { formEffect } from "../lib/form-effect.js";
import { formSchema } from "../lib/form-schema.js";
import { formValues } from "../lib/form-values.js";
import { createFormField } from "./form-field.js";
import { createStore } from "./store.js";

/** Internal token state shared with the form instance. */
export interface FormTokenInternal<S extends FormSchema> {
  readonly schema: S;
  readonly standard: StandardSchema.StandardSchemaV1<unknown, unknown>;
  readonly effectSchema: Schema.Top | undefined;
  readonly options: import("../types/form.js").FormOptions<S>;
  readonly store: WritableStore<Form<S> | undefined>;
  readonly fieldSpecs: Map<string, FormFieldSpec>;
  readonly validations: Map<string, AnyValidation>;
  readonly schemaPointers: readonly string[];
}

type AnyValidation = Validation.Validation<{ readonly [name: string]: Schema.Top }>;

type FormCheck = (value: unknown, values: unknown) => FormCheckResult;

type ScopeSpec =
  | { readonly kind: "all" }
  | { readonly kind: "fields"; readonly fields: readonly string[] }
  | { readonly kind: "array"; readonly path: string }
  | { readonly kind: "item"; readonly path: string };

interface FieldEntry {
  readonly store: WritableStore<Validation.Field<unknown>>;
  last: Validation.Field<unknown>;
  readonly binding: Field<unknown>;
}

interface ScopeEntry {
  readonly spec: ScopeSpec;
  readonly store: WritableStore<FormState<FormValues<any>>>;
  last: FormState<FormValues<any>>;
}

interface PendingCheck {
  readonly promise: Promise<void>;
  readonly resolve: () => void;
}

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

function isIterator(value: unknown): value is Iterator<unknown, unknown, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    "next" in value &&
    typeof (value as { next?: unknown }).next === "function" &&
    "return" in value &&
    typeof (value as { return?: unknown }).return === "function" &&
    "throw" in value &&
    typeof (value as { throw?: unknown }).throw === "function" &&
    ((Symbol.iterator in value &&
      typeof (value as { [Symbol.iterator]?: unknown })[Symbol.iterator] === "function") ||
      (Symbol.asyncIterator in value &&
        typeof (value as { [Symbol.asyncIterator]?: unknown })[Symbol.asyncIterator] ===
          "function"))
  );
}

function isIteratorStep(value: unknown): value is IteratorResult<unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    (!("done" in value) || typeof (value as { done?: unknown }).done === "boolean")
  );
}

function resolveCheckValue(value: unknown): Effect.Effect<unknown, unknown, unknown> {
  if (Effect.isEffect(value)) {
    return value as Effect.Effect<unknown, unknown, unknown>;
  }
  if (isIterator(value)) {
    return iteratorCheckEffect(value);
  }
  if (formSchema.isPromiseLike(value)) {
    return Effect.promise(() => Promise.resolve(value));
  }
  return Effect.succeed(value);
}

function yieldedCheckValue(value: unknown): Effect.Effect<unknown, unknown, unknown> {
  if (Context.isKey(value)) {
    return Effect.service(value);
  }
  return resolveCheckValue(value);
}

function iteratorCheckEffect(
  iterator: Iterator<unknown, unknown, unknown>,
): Effect.Effect<unknown, unknown, unknown> {
  const step = (
    method: "next" | "return",
    value?: unknown,
  ): Effect.Effect<IteratorResult<unknown>, unknown, unknown> =>
    Effect.suspend(() => {
      try {
        const methodFn = iterator[method];
        if (typeof methodFn !== "function") {
          return Effect.fail("Generator is missing a method");
        }
        const result = methodFn.call(iterator, value);
        if (formSchema.isPromiseLike(result)) {
          return Effect.flatMap(
            Effect.promise(() => Promise.resolve(result)),
            (resolved) =>
              isIteratorStep(resolved)
                ? Effect.succeed(resolved)
                : Effect.fail("Generator methods must produce iterator results"),
          );
        }
        return isIteratorStep(result)
          ? Effect.succeed(result)
          : Effect.fail("Generator methods must produce iterator results");
      } catch (error) {
        return Effect.fail(error);
      }
    });
  const consume = (method: "next" | "return"): Effect.Effect<unknown, unknown, unknown> =>
    Effect.gen(function* () {
      let state = yield* step(method);
      while (!state.done) {
        const next = yield* yieldedCheckValue(state.value);
        state = yield* step("next", next);
      }
      return state.value;
    });
  return Effect.acquireUseRelease(
    Effect.succeed(iterator),
    () => consume("next"),
    () => Effect.asVoid(consume("return")),
  );
}

function normalizeCheckResult(
  value: unknown,
): Effect.Effect<ReadonlyArray<string>, unknown, unknown> {
  return Effect.map(resolveCheckValue(value), (result) => result as ReadonlyArray<string>);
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
  const derivedFields = new Map<string, Validation.Field<unknown>>();
  const fields = new Map<string, FieldEntry>();
  const scopeEntries: ScopeEntry[] = [];
  const scopeCache = new Map<string, FormScope<S>>();
  const arrayFields = new Map<string, FormArrayField<unknown, FormSchema>>();
  const itemScopes = new Map<string, FormItemScope<S>>();
  let rootScope: FormScope<S> | undefined;

  const checkResults = new Map<string, AsyncResult.AsyncResult<ReadonlyArray<string>, never>>();
  const checkValues = new Map<string, unknown>();
  const checkGenerations = new Map<string, number>();
  const checkCancels = new Map<string, () => void>();
  const checkPending = new Map<string, PendingCheck>();

  function registerPointer(pointer: string): void {
    if (!seenPointers.has(pointer)) {
      seenPointers.add(pointer);
      pointerOrder.push(pointer);
    }
  }

  for (const pointer of token.schemaPointers) {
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
    const hasCheck = checksMap[pointer] !== undefined && checkResults.has(pointer);
    const check = hasCheck ? checkResults.get(pointer) : undefined;
    const checks = check ? { [pointer]: check } : undefined;
    if (hasCheck) {
      synthetic.submitted = true;
    }
    const result = validation.validate(synthetic as never, checks as never);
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

  function cancelCheck(pointer: string): void {
    const cancel = checkCancels.get(pointer);
    if (cancel) {
      checkCancels.delete(pointer);
      cancel();
    }
    const pending = checkPending.get(pointer);
    if (pending) {
      checkPending.delete(pointer);
      pending.resolve();
    }
    checkGenerations.set(pointer, (checkGenerations.get(pointer) ?? 0) + 1);
  }

  function startCheck(pointer: string): void {
    const fn = checksMap[pointer];
    if (!fn) {
      cancelCheck(pointer);
      checkResults.delete(pointer);
      checkValues.delete(pointer);
      return;
    }
    if (isRemovedPointer(pointer) || !passesSync(pointer)) {
      cancelCheck(pointer);
      checkResults.delete(pointer);
      checkValues.delete(pointer);
      return;
    }
    const value = formValues.getPointer(values, pointer);
    if (
      checkResults.has(pointer) &&
      checkValues.has(pointer) &&
      formValues.equal(checkValues.get(pointer), value)
    ) {
      return;
    }
    cancelCheck(pointer);
    const generation = (checkGenerations.get(pointer) ?? 0) + 1;
    checkGenerations.set(pointer, generation);
    checkValues.set(pointer, formValues.clone(value));
    checkResults.set(pointer, AsyncResult.initial(true));
    let cancelled = false;
    let resolvePending: () => void = () => {};
    const promise = new Promise<void>((resolve) => {
      resolvePending = resolve;
    });
    checkPending.set(pointer, { promise, resolve: resolvePending });
    const commit = (errors: ReadonlyArray<string>): void => {
      if (cancelled || checkGenerations.get(pointer) !== generation) {
        return;
      }
      checkResults.set(pointer, AsyncResult.success(errors));
      const pending = checkPending.get(pointer);
      if (pending) {
        checkPending.delete(pointer);
        pending.resolve();
      }
      checkCancels.delete(pointer);
      refresh();
    };
    let effect: Effect.Effect<ReadonlyArray<string>, unknown, unknown>;
    try {
      effect = normalizeCheckResult(fn(value, values));
    } catch (error) {
      effect = Effect.fail(error);
    }
    const fiber = Effect.runFork(
      Effect.map(
        Effect.exit(effect as Effect.Effect<ReadonlyArray<string>, unknown, never>),
        (exit) => {
          if (Exit.isSuccess(exit)) {
            commit(exit.value);
          } else {
            commit([formSchema.messageOf(Cause.squash(exit.cause))]);
          }
        },
      ),
    );
    checkCancels.set(pointer, () => {
      cancelled = true;
      Effect.runFork(Fiber.interrupt(fiber));
    });
  }

  function syncChecksForChanged(changedPointer: string): void {
    for (const checkPointer of Object.keys(checksMap)) {
      if (formValues.overlaps(checkPointer, changedPointer)) {
        startCheck(checkPointer);
      }
    }
  }

  function cancelChecksUnder(prefix: string): void {
    const pointers = new Set(checkResults.keys());
    for (const pointer of checkCancels.keys()) {
      pointers.add(pointer);
    }
    for (const checkPointer of pointers) {
      if (formValues.overlaps(checkPointer, prefix)) {
        cancelCheck(checkPointer);
        checkResults.delete(checkPointer);
        checkValues.delete(checkPointer);
      }
    }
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

  function scopeValues(spec: ScopeSpec): unknown {
    return scopeValuesOf(values, spec);
  }

  function scopeInitialValues(spec: ScopeSpec): unknown {
    return scopeValuesOf(resolvedInitial, spec);
  }

  function buildScopeState(spec: ScopeSpec): FormState<FormValues<S>> {
    const rejectedEntries = [...rejected].filter(([pointer]) => matchesScope(pointer, spec));
    const errors = collectErrors(pointerOrder.filter((pointer) => matchesScope(pointer, spec)));
    return {
      values: scopeValues(spec) as never,
      edited: edited.filter((pointer) => matchesScope(pointer, spec)) as never,
      submitted,
      rejected: Object.fromEntries(rejectedEntries) as never,
      removed: removed.filter((row) => rowInScope(row, spec)) as never,
      errors,
    };
  }

  function removedRowsForScope(spec: ScopeSpec): ReadonlyArray<RemovedRow> {
    return removed
      .filter((row) => rowInScope(row, spec))
      .map((row) => ({ path: row, value: formValues.getPointer(values, row) }));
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

  function patchForScope(spec: ScopeSpec): FormPatch {
    const result: { removed: RemovedRow[]; appended: RemovedRow[]; changed: RemovedRow[] } = {
      removed: [],
      appended: [],
      changed: [],
    };
    const arrayPointers = new Set([
      ...collectArrayPointers(values),
      ...collectArrayPointers(resolvedInitial),
    ]);
    const removedSet = new Set(removed);
    const appendedSet = new Set(appended);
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

  function validateScope(spec: ScopeSpec): boolean {
    const pointers = pointerOrder.filter(
      (pointer) => matchesScope(pointer, spec) && !isRemovedPointer(pointer),
    );
    for (const pointer of pointers) {
      addUnique(tried, pointer);
    }
    for (const checkPointer of Object.keys(checksMap)) {
      if (matchesScope(checkPointer, spec) && !isRemovedPointer(checkPointer)) {
        startCheck(checkPointer);
      }
    }
    refresh();
    let valid = true;
    for (const pointer of pointers) {
      const field = derivedField(pointer);
      if (field._tag === "Invalid" || field._tag === "Validating") {
        valid = false;
      }
    }
    return valid;
  }

  function validateField(path: string): boolean {
    formValues.parsePointer(path);
    registerPointer(path);
    const pointers = pointerOrder.filter(
      (pointer) =>
        !isRemovedPointer(pointer) && (pointer === path || formValues.isUnder(pointer, path)),
    );
    for (const pointer of pointers) {
      addUnique(tried, pointer);
    }
    for (const checkPointer of Object.keys(checksMap)) {
      if (
        !isRemovedPointer(checkPointer) &&
        (checkPointer === path || formValues.isUnder(checkPointer, path))
      ) {
        startCheck(checkPointer);
      }
    }
    refresh();
    let valid = true;
    for (const pointer of pointers) {
      const field = derivedField(pointer);
      if (field._tag === "Invalid" || field._tag === "Validating") {
        valid = false;
      }
    }
    return valid;
  }

  function setValue(path: string, value: unknown): void {
    const tokens = formValues.parsePointer(path);
    const previous = formValues.getAt(values, tokens);
    if (formValues.equal(previous, value)) {
      return;
    }
    values = formValues.setAt(values, tokens, formValues.clone(value));
    addUnique(edited, path);
    clearRejectedUnder(path);
    if (Array.isArray(previous) || Array.isArray(value)) {
      clearRemovedAndAppendedUnder(path);
    }
    syncChecksForChanged(path);
    refresh();
  }

  function applyRejectEntries(entries: ReadonlyMap<string, readonly string[]>): void {
    let changed = false;
    for (const [path, list] of entries) {
      if (list.length === 0) {
        if (rejected.delete(path)) {
          changed = true;
        }
      } else {
        rejected.set(path, [...list]);
        registerPointer(path);
        changed = true;
      }
    }
    if (changed) {
      refresh();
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
    for (const pointer of changed) {
      clearRejectedUnder(pointer);
      clearRemovedAndAppendedUnder(pointer);
    }
    for (const checkPointer of Object.keys(checksMap)) {
      if (
        [...changed].some((changedPointer) => formValues.overlaps(checkPointer, changedPointer))
      ) {
        startCheck(checkPointer);
      }
    }
    refresh();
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
    const pendingPointers = new Set(checkCancels.keys());
    for (const pointer of checkPending.keys()) {
      pendingPointers.add(pointer);
    }
    for (const pointer of pendingPointers) {
      cancelCheck(pointer);
    }
    checkResults.clear();
    checkValues.clear();
    refresh();
  }

  function appendRow(path: string, value: unknown): void {
    const current = formValues.getPointer(values, path);
    const list = Array.isArray(current) ? current : [];
    values = formValues.setPointer(values, path, [...list, formValues.clone(value)]);
    const rowPath = `${path}/${list.length}`;
    addUnique(appended, rowPath);
    syncChecksForChanged(rowPath);
    refresh();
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
    cancelChecksUnder(rowPath);
    refresh();
  }

  function restoreRow(path: string, index: number): void {
    assertRowIndex(path, index);
    const rowPath = `${path}/${index}`;
    if (!removed.includes(rowPath)) {
      return;
    }
    removed = removed.filter((row) => row !== rowPath);
    syncChecksForChanged(rowPath);
    refresh();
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
    const movedResults = new Map<string, AsyncResult.AsyncResult<ReadonlyArray<string>, never>>();
    const movedValues = new Map<string, unknown>();
    const swappedChecks = new Set(checkResults.keys());
    for (const pointer of checkCancels.keys()) {
      swappedChecks.add(pointer);
    }
    for (const checkPointer of swappedChecks) {
      if (formValues.isUnder(checkPointer, aPath) || formValues.isUnder(checkPointer, bPath)) {
        cancelCheck(checkPointer);
        const result = checkResults.get(checkPointer);
        const value = checkValues.get(checkPointer);
        if (result && result._tag === "Success" && !result.waiting) {
          movedResults.set(mapPointer(checkPointer), result);
          if (value !== undefined) {
            movedValues.set(mapPointer(checkPointer), value);
          }
        }
        checkResults.delete(checkPointer);
        checkValues.delete(checkPointer);
      }
    }
    edited = edited.map(mapPointer);
    tried = tried.map(mapPointer);
    rejected = new Map(
      [...rejected].map(([pointer, errors]) => [mapPointer(pointer), errors] as const),
    );
    removed = removed.map(mapPointer);
    appended = appended.map(mapPointer);
    for (const [pointer, result] of movedResults) {
      checkResults.set(pointer, result);
    }
    for (const [pointer, value] of movedValues) {
      checkValues.set(pointer, value);
    }
    syncChecksForChanged(aPath);
    syncChecksForChanged(bPath);
    refresh();
  }

  function normalizeFields(fields: readonly FormPointer<FormValues<S>>[]): readonly string[] {
    const unique = [...new Set(fields as readonly string[])];
    for (const pointer of unique) {
      formValues.parsePointer(pointer);
    }
    return unique
      .filter(
        (pointer) =>
          !unique.some((other) => other !== pointer && formValues.isUnder(pointer, other)),
      )
      .sort();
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

  function isPointerEdited(pointer: string): boolean {
    return edited.some((editedPointer) => formValues.overlaps(editedPointer, pointer));
  }

  function isPointerDirty(pointer: string): boolean {
    return !formValues.equal(
      formValues.getPointer(values, pointer),
      formValues.getPointer(resolvedInitial, pointer),
    );
  }

  function isArrayPointer(path: string): boolean {
    if (token.effectSchema && formSchema.isArrayAt(token.effectSchema, path)) {
      return true;
    }
    return Array.isArray(formValues.getPointer(values, path));
  }

  function getOrCreateFieldBase(path: string): Field<unknown> {
    formValues.parsePointer(path);
    const existing = fields.get(path);
    if (existing) {
      return existing.binding;
    }
    registerPointer(path);
    const initialField = derivedField(path);
    derivedFields.set(path, initialField);
    const store = createStore<Validation.Field<unknown>>(initialField);
    const binding = createFormField<unknown>(path, store, {
      read: (pointer) => derivedField(pointer),
      setValue: (pointer, value) => setValue(pointer, value),
      validate: (pointer) => validateField(pointer),
      reject: (pointer, errors) => rejectField(pointer, errors),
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
        const current = formValues.getPointer(values, path);
        if (!Array.isArray(current)) {
          return [];
        }
        const result: FormItemScope<S>[] = [];
        current.forEach((_, index) => {
          const rowPath = `${path}/${index}`;
          if (options?.includeRemoved === true || !isRemovedPointer(rowPath)) {
            result.push(getOrCreateItemScope(rowPath));
          }
        });
        return result;
      },
      append: (value: unknown) => appendRow(path, value),
      remove: (index: number) => removeRow(path, index),
      restore: (index: number) => restoreRow(path, index),
      swap: (a: number, b: number) => swapRows(path, a, b),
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
        return isRemovedPointer(rowPath);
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
    const read = (): FormState<FormValues<S>> => (store ? store.get() : rootStore.get());
    const subscribe = (reader: (value: FormState<FormValues<S>>) => void): (() => void) =>
      store ? store.subscribe(reader) : rootStore.subscribe(reader);
    const scope = {
      get: read,
      subscribe,
      values: () => scopeValues(spec) as never,
      errors: () => read().errors,
      edited: () => edited.some((pointer) => pointerInScope(pointer, spec)),
      dirty: () => !formValues.equal(scopeValues(spec), scopeInitialValues(spec)),
      submitted: () => submitted,
      validate: () => validateScope(spec),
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
      setValue: (path: FormPointer<FormValues<S>>, value: never) => setValue(path, value),
      reject: (errors: FormRejectErrors<FormValues<S>>) => {
        const entries = new Map<string, string[]>();
        collectRejectEntries(errors, "", entries);
        const filtered = new Map<string, string[]>();
        for (const [path, list] of entries) {
          if (matchesScope(path, spec)) {
            filtered.set(path, list);
          }
        }
        applyRejectEntries(filtered);
      },
      rejectField: (path: FormPointer<FormValues<S>>, errors: FormErrorValue) => {
        if (matchesScope(path, spec)) {
          rejectField(path, errors);
        }
      },
    } as unknown as FormScope<S>;
    return scope;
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

  function refresh(): void {
    ensurePointersFromValues();
    derivedFields.clear();
    for (const pointer of pointerOrder) {
      derivedFields.set(pointer, deriveField(pointer));
    }
    for (const [pointer, entry] of fields) {
      const next = derivedField(pointer);
      if (!fieldEqual(entry.last, next)) {
        entry.last = next;
        entry.store.set(next);
      }
    }
    const nextRoot = buildRootState();
    if (!formValues.equal(lastRootState, nextRoot)) {
      lastRootState = nextRoot;
      rootStore.set(nextRoot);
    }
    for (const entry of scopeEntries) {
      const next = buildScopeState(entry.spec) as unknown as FormState<FormValues<any>>;
      if (!formValues.equal(entry.last, next)) {
        entry.last = next;
        entry.store.set(next);
      }
    }
  }

  function isFormFieldPointer(pointer: string): boolean {
    if (pointer === "") {
      return false;
    }
    if (fields.has(pointer) || token.schemaPointers.includes(pointer)) {
      return true;
    }
    return formValues.leafPointers(values).includes(pointer);
  }

  function mapCompactedPointer(pointer: string): string {
    const tokens = formValues.parsePointer(pointer);
    const removedSet = new Set(removed);
    const mapped: string[] = [];
    let node: unknown = values;
    for (const token of tokens) {
      if (Array.isArray(node)) {
        const compactedIndex = Number(token);
        if (!Number.isInteger(compactedIndex) || compactedIndex < 0) {
          mapped.push(token);
          node = undefined;
          continue;
        }
        let seen = 0;
        let originalIndex = -1;
        for (let index = 0; index < node.length; index += 1) {
          const rowPath = formValues.formatPointer([...mapped, String(index)]);
          if (removedSet.has(rowPath)) {
            continue;
          }
          if (seen === compactedIndex) {
            originalIndex = index;
            break;
          }
          seen += 1;
        }
        if (originalIndex === -1) {
          mapped.push(token);
          node = undefined;
        } else {
          mapped.push(String(originalIndex));
          node = node[originalIndex];
        }
      } else if (formValues.isPlainObject(node)) {
        mapped.push(token);
        node = node[token];
      } else {
        mapped.push(token);
        node = undefined;
      }
    }
    return formValues.formatPointer(mapped);
  }

  function parse(): ReturnType<Form<S>["parse"]> {
    const effect = Effect.suspend(() =>
      Effect.gen(function* () {
        submitted = true;
        for (const pointer of pointerOrder) {
          if (!isRemovedPointer(pointer)) {
            addUnique(tried, pointer);
          }
        }
        for (const checkPointer of Object.keys(checksMap)) {
          if (!isRemovedPointer(checkPointer)) {
            startCheck(checkPointer);
          }
        }
        refresh();
        const pending = [...checkPending.values()].map((entry) => entry.promise);
        if (pending.length > 0) {
          yield* Effect.promise(() => Promise.all(pending));
        }
        refresh();
        const pointers = pointerOrder.filter((pointer) => !isRemovedPointer(pointer));
        const fieldErrors = collectErrors(pointers);
        if (fieldErrors.length > 0) {
          return yield* Effect.fail(
            new FormInvalid<FormValues<S>>({
              message: "The form is invalid",
              values: formValues.clone(values) as FormValues<S>,
              errors: fieldErrors,
            }),
          );
        }
        const activeValues = formValues.compact(values, new Set(removed));
        const validation = Effect.suspend(() => {
          try {
            const result = token.standard["~standard"].validate(activeValues);
            if (formSchema.isPromiseLike(result)) {
              return Effect.tryPromise({
                try: () => Promise.resolve(result),
                catch: (error) => formSchema.messageOf(error),
              });
            }
            return Effect.succeed(result);
          } catch (error) {
            return Effect.fail(error);
          }
        });
        const outcome = yield* Effect.result(validation);
        if (Result.isFailure(outcome)) {
          const message = formSchema.messageOf(outcome.failure);
          return yield* Effect.fail(
            new FormInvalid<FormValues<S>>({
              message,
              values: formValues.clone(values) as FormValues<S>,
              errors: [{ path: "", errors: [message] }],
            }),
          );
        }
        const result = outcome.success as StandardSchema.StandardSchemaV1.Result<unknown>;
        if ("issues" in result && result.issues) {
          const grouped = new Map<string, string[]>();
          const fieldErrors = new Map<string, string[]>();
          for (const issue of result.issues) {
            const pointer = mapCompactedPointer(formSchema.issuePointer(issue.path));
            const list = grouped.get(pointer) ?? [];
            list.push(issue.message);
            grouped.set(pointer, list);
            if (isFormFieldPointer(pointer)) {
              const fieldList = fieldErrors.get(pointer) ?? [];
              fieldList.push(issue.message);
              fieldErrors.set(pointer, fieldList);
            }
          }
          let changed = false;
          for (const [pointer, errors] of fieldErrors) {
            if (errors.length > 0) {
              rejected.set(pointer, errors);
              registerPointer(pointer);
              changed = true;
            }
          }
          if (changed) {
            refresh();
          }
          const errors: FieldError[] = [...grouped].map(([path, errors]) => ({
            path,
            errors,
          }));
          return yield* Effect.fail(
            new FormInvalid<FormValues<S>>({
              message: "The form is invalid",
              values: formValues.clone(values) as FormValues<S>,
              errors,
            }),
          );
        }
        return result.value as FormOutput<S>;
      }),
    );
    return formEffect(effect);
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
    parse: () => parse(),
  } as unknown as Form<S>;

  refresh();
  return form;
}
