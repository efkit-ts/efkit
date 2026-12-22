import type { Effect, Schema, StandardSchema } from "effect";
import type { FormInvalid } from "../errors/form-invalid.js";
import type { FormNotReady } from "../errors/form-not-ready.js";

/** A schema a form validates and parses with: an Effect Schema or a Standard Schema v1. */
export type FormSchema = StandardSchema.StandardSchemaV1 | Schema.Top;

/** The control values a form holds: the encoded side for an Effect Schema, the input for a Standard Schema. */
export type FormValues<S extends FormSchema> = S extends Schema.Top
  ? S["Encoded"]
  : S extends StandardSchema.StandardSchemaV1
    ? StandardSchema.StandardSchemaV1.InferInput<S>
    : never;

/** The parsed value `parse()` yields: the decoded side for an Effect Schema, the output for a Standard Schema. */
export type FormOutput<S extends FormSchema> = S extends Schema.Top
  ? S["Type"]
  : S extends StandardSchema.StandardSchemaV1
    ? StandardSchema.StandardSchemaV1.InferOutput<S>
    : never;

/** Escapes `~` as `~0`, then `/` as `~1`: the JSON Pointer form of a property name. */
type Escape<S extends string> = EscapeSlash<EscapeTilde<S>>;

type EscapeTilde<S extends string> = S extends `${infer head}~${infer rest}`
  ? `${head}~0${EscapeTilde<rest>}`
  : S;

type EscapeSlash<S extends string> = S extends `${infer head}/${infer rest}`
  ? `${head}~1${EscapeSlash<rest>}`
  : S;

/** Reads a JSON Pointer reference token back as a property name. */
type Unescape<S extends string> = S extends `${infer head}~1${infer rest}`
  ? `${head}/${Unescape<rest>}`
  : S extends `${infer head}~0${infer rest}`
    ? `${head}~${Unescape<rest>}`
    : S;

type Atom = null | undefined | string | number | boolean | bigint | symbol | Date | Function;
type Keys<T> = T extends readonly unknown[] ? never : keyof T & string;

type Pointers<T, Prefix extends string, Depth extends readonly unknown[]> = [
  Depth["length"],
] extends [6]
  ? never
  : T extends readonly unknown[]
    ? | `${Prefix}/${number}`
      | `${Prefix}/-`
      | Pointers<T[number], `${Prefix}/${number}`, [...Depth, unknown]>
    : T extends Atom
      ? never
      : object extends T
        ? never
        : {
            [K in Keys<T>]: T[K] extends Function
              ? never
              : | `${Prefix}/${Escape<K>}`
                | Pointers<T[K], `${Prefix}/${Escape<K>}`, [...Depth, unknown]>;
          }[Keys<T>];

/** A JSON Pointer to a property of `T`, six levels deep at most. */
export type FormPointer<Values> = Pointers<Values, "", []>;

type Child<T, K> = T extends readonly (infer Element)[]
  ? K extends `${number}` | "-"
    ? Element
    : never
  : K extends keyof T
    ? T[K]
    : never;

/** The value of `T` at one of its pointers. */
export type PointerValue<T, P extends string> = P extends `/${infer head}/${infer rest}`
  ? PointerValue<Child<T, Unescape<head>>, `/${rest}`>
  : P extends `/${infer head}`
    ? Child<T, Unescape<head>>
    : never;

/** The value at a pointer, with the root pointer `""` naming the whole value. */
export type ValueAt<Values, P extends string> = P extends "" ? Values : PointerValue<Values, P>;

type ScopeValues<Values> =
  Values extends ReadonlyArray<infer Item>
    ? ReadonlyArray<ScopeValues<Item>>
    : Values extends object
      ? { readonly [K in keyof Values]?: ScopeValues<Values[K]> }
      : Values;

/** What an async field check may return: messages, or work that produces them. */
export type FormCheckResult =
  | ReadonlyArray<string>
  | PromiseLike<ReadonlyArray<string>>
  | Effect.Effect<ReadonlyArray<string>, unknown, unknown>
  | Generator<unknown, ReadonlyArray<string>, unknown>;

/** Async field checks by JSON Pointer; empty errors mean valid. */
export type FormChecks<S extends FormSchema> = {
  readonly [P in FormPointer<FormValues<S>>]?: (
    value: PointerValue<FormValues<S>, P>,
    values: FormValues<S>,
  ) => FormCheckResult;
};

/** What `createForm` takes: validation mode and error reporting for the token. */
export interface FormOptions<_S extends FormSchema> {
  /** When a field starts showing its result; defaults to `"onSubmit"`. */
  readonly mode?: "onChange" | "onBlur" | "onSubmit" | undefined;
  /** `"first"` reports the first failing rule; `"all"` reports every one. */
  readonly errors?: "first" | "all" | undefined;
}

/** What one instance of a form takes when created. */
export interface UseFormOptions<S extends FormSchema> {
  /** Initial control values for this instance. */
  readonly initialValues: FormValues<S>;
  /** Async field checks by JSON Pointer; empty errors mean valid. */
  readonly checks?: FormChecks<S> | undefined;
}

/** A nested patch for `form.setValues`: objects merge, leaves and arrays replace. */
export type FormValuesPatch<Values> = Values extends readonly unknown[]
  ? Values
  : Values extends object
    ? { readonly [K in keyof Values]?: FormValuesPatch<Values[K]> }
    : Values;

/** A field's error messages: one message or a list. */
export type FormErrorValue = string | readonly string[];

/** A nested error map mirroring the form values, accepted by `reject`. */
export type FormRejectErrors<Values> =
  | FormErrorValue
  | (Values extends readonly (infer Item)[]
      ? ReadonlyArray<FormRejectErrors<Item>>
      : Values extends object
        ? { readonly [K in keyof Values]?: FormRejectErrors<Values[K]> }
        : never);

/** What a sub-context takes: the root-relative pointers whose fields it owns. */
export interface FormContextOptions<S extends FormSchema> {
  /** Restrict this context to these field pointers; a pointer covers descendants. */
  readonly fields?: readonly FormPointer<FormValues<S>>[] | undefined;
}

/** A form-level error, keyed by the field's full JSON Pointer. */
export interface FieldError {
  /** Full JSON Pointer of the field. */
  readonly path: string;
  readonly errors: readonly string[];
}

/** Field errors of a form or sub-context. */
export type FormErrors = readonly FieldError[];

/** A removed array row: its row pointer and its control value. */
export interface RemovedRow {
  readonly path: string;
  readonly value: unknown;
}

/** Patch operations derived from the current data and removed marks. */
export interface FormPatch {
  readonly removed: ReadonlyArray<RemovedRow>;
  readonly appended: ReadonlyArray<RemovedRow>;
  readonly changed: ReadonlyArray<RemovedRow>;
}

/** The internal state of a form or sub-context: control values and user/server state. */
export interface FormState<Values> {
  /** For a sub-context, only its fields' subset of the form values. */
  readonly values: ScopeValues<Values>;
  readonly edited: ReadonlyArray<FormPointer<Values>>;
  readonly submitted: boolean;
  readonly rejected: {
    readonly [P in FormPointer<Values>]?: ReadonlyArray<string>;
  };
  /** Row pointers marked removed by `array.remove()`. */
  readonly removed: ReadonlyArray<FormPointer<Values>>;
  /** Field errors of this scope's fields, by full JSON Pointer. */
  readonly errors: FormErrors;
}

/** @deprecated Use `FormState`. */
export type FormScopeState<Values> = FormState<Values>;

/** What `alert`, `confirm` and `prompt` style form actions return: an Effect with the Promise of it. */
export interface FormEffect<A, E> extends Effect.Effect<A, E> {
  promise(): Promise<A>;
}

/** The token returned by `createForm`: the schema, options, active instance store and parse Effect. */
export interface FormContext<S extends FormSchema> {
  readonly schema: S;
  readonly options: FormOptions<S>;
  readonly submitted: FormEffect<FormOutput<S>, FormInvalid<FormValues<S>> | FormNotReady>;
  create(this: void, options: UseFormOptions<S>): Form<S>;
}

/** One field's derived binding: explicit reads, native prop getters and direct actions. */
export interface Field<A> {
  readonly name: string;
  value(this: void): A;
  errors(this: void): ReadonlyArray<string>;
  edited(this: void): boolean;
  dirty(this: void): boolean;
  setValue(this: void, value: A): void;
  reject(this: void, errors: FormErrorValue): void;
  validate(this: void): boolean;
  getProps(): ControlledFieldProps<A>;
  getProps(kind: "controlled"): ControlledFieldProps<A>;
  getProps(kind: TextInputKind): InputTextProps<A>;
  getProps(kind: "input:checkbox"): CheckboxFieldProps;
  getProps(kind: "input:radio", options: RadioOptions): RadioFieldProps;
  getProps(kind: "input:file", options?: FileOptions): FileFieldProps;
  getProps(kind: "input:hidden"): HiddenFieldProps<A>;
  getProps(kind: "textarea"): TextareaFieldProps<A>;
  getProps(kind: "select"): SelectFieldProps<A>;
  getProps(kind: "select:multiple"): SelectFieldProps<A[]>;
}

type ElementOf<A> = A extends readonly (infer Item)[] ? Item : never;

/** A field whose pointer names an array, adding row operations to the field binding. */
export interface FormArrayField<A, S extends FormSchema = FormSchema> extends Field<A> {
  readonly path: string;
  at(this: void, index: number): FormItemScope<S>;
  items(this: void, options?: AsArrayOptions): ReadonlyArray<FormItemScope<S>>;
  append(this: void, value: ElementOf<A>): void;
  remove(this: void, index: number): void;
  restore(this: void, index: number): void;
  swap(this: void, a: number, b: number): void;
  removed(this: void): ReadonlyArray<RemovedRow>;
}

type FieldForValue<A, S extends FormSchema> = A extends readonly unknown[]
  ? FormArrayField<A, S>
  : Field<A>;

/** The field type selected by the value at a JSON Pointer. */
export type FormFieldFor<
  Values,
  P extends FormPointer<Values>,
  S extends FormSchema = FormSchema,
> = FieldForValue<PointerValue<Values, P>, S>;

/** A view of a form restricted to a field set, or the root form without its form-level actions. */
export interface FormScope<S extends FormSchema> {
  values(this: void): FormValues<S>;
  errors(this: void): FormErrors;
  edited(this: void): boolean;
  dirty(this: void): boolean;
  submitted(this: void): boolean;
  validate(this: void): boolean;
  removed(this: void): ReadonlyArray<RemovedRow>;
  patch(this: void): FormPatch;
  field<P extends FormPointer<FormValues<S>>>(
    this: void,
    path: P,
  ): FormFieldFor<FormValues<S>, P, S>;
  array<P extends FormPointer<FormValues<S>>>(
    this: void,
    path: P,
  ): FormArrayField<PointerValue<FormValues<S>, P>, S>;
  setValue<P extends FormPointer<FormValues<S>>>(
    this: void,
    path: P,
    value: PointerValue<FormValues<S>, P>,
  ): void;
  reject(this: void, errors: FormRejectErrors<FormValues<S>>): void;
  rejectField(this: void, path: FormPointer<FormValues<S>> | "", errors: FormErrorValue): void;
}

/** One row of an array: its actual index and whether it is removed. */
export interface FormItemScope<S extends FormSchema> extends Omit<FormScope<S>, "removed"> {
  /** Actual index in the array, even when removed rows are skipped. */
  readonly index: number;
  readonly removed: boolean;
}

/** Options for `FormArrayField.items()`. */
export interface AsArrayOptions {
  /** Include removed rows so the UI can show them as disabled. Default false. */
  readonly includeRemoved?: boolean | undefined;
}

/** An array field scope: the array field and its row operations. */
export interface FormArrayScope<
  S extends FormSchema,
  P extends FormPointer<FormValues<S>>,
> extends FormArrayField<PointerValue<FormValues<S>, P>, S> {
  readonly path: P;
}

/** The form-level instance returned by `useForm` and `token.create`. */
export interface Form<S extends FormSchema> extends FormScope<S> {
  setValues(this: void, values: FormValuesPatch<FormValues<S>>): void;
  reset(this: void, values?: FormValues<S>): void;
  parse(this: void): FormEffect<FormOutput<S>, FormInvalid<FormValues<S>>>;
}

/** The data-bearing text-like HTML input kinds. */
export type TextInputKind =
  | "input"
  | "input:text"
  | "input:search"
  | "input:tel"
  | "input:url"
  | "input:email"
  | "input:password"
  | "input:date"
  | "input:month"
  | "input:week"
  | "input:time"
  | "input:datetime-local"
  | "input:number"
  | "input:range"
  | "input:color";

/** Every control family `Field.getProps` binds. */
export type FieldPropsKind =
  | "controlled"
  | TextInputKind
  | "input:checkbox"
  | "input:radio"
  | "input:file"
  | "input:hidden"
  | "textarea"
  | "select"
  | "select:multiple";

/** Props for a custom controlled component. */
export interface ControlledFieldProps<A> {
  readonly name: string;
  readonly value: A;
  onChange(this: void, value: A): void;
  onBlur(this: void): void;
}

/** Options for one radio in a radio group. */
export interface RadioOptions {
  /** The option's value this radio represents. */
  readonly value: string;
}

/** Options for a file input. */
export interface FileOptions {
  readonly multiple?: boolean | undefined;
}

/** The structural native event `getProps` handlers read. */
export interface FieldEvent {
  readonly currentTarget: EventTarget | null;
  readonly target?: EventTarget | null;
}

/** Props for a text-like `<input>`. */
export interface InputTextProps<A> {
  readonly name: string;
  readonly type: string;
  readonly value: A;
  onInput(this: void, event: FieldEvent): void;
  onBlur(this: void, event?: FieldEvent): void;
}

/** Props for `<input type="checkbox">`. */
export interface CheckboxFieldProps {
  readonly name: string;
  readonly type: "checkbox";
  readonly checked: boolean;
  onChange(this: void, event: FieldEvent): void;
  onBlur(this: void, event?: FieldEvent): void;
}

/** Props for `<input type="radio">`. */
export interface RadioFieldProps {
  readonly name: string;
  readonly type: "radio";
  readonly value: string;
  readonly checked: boolean;
  onChange(this: void, event: FieldEvent): void;
  onBlur(this: void, event?: FieldEvent): void;
}

/** Props for `<input type="file">`. */
export interface FileFieldProps {
  readonly name: string;
  readonly type: "file";
  readonly multiple?: boolean;
  onChange(this: void, event: FieldEvent): void;
  onBlur(this: void, event?: FieldEvent): void;
}

/** Props for `<input type="hidden">`. */
export interface HiddenFieldProps<A> {
  readonly name: string;
  readonly type: "hidden";
  readonly value: A;
}

/** Props for `<textarea>`. */
export interface TextareaFieldProps<A> {
  readonly name: string;
  readonly value: A;
  onInput(this: void, event: FieldEvent): void;
  onBlur(this: void, event?: FieldEvent): void;
}

/** Props for `<select>`. */
export interface SelectFieldProps<A> {
  readonly name: string;
  readonly value: A;
  readonly multiple?: boolean;
  onChange(this: void, event: FieldEvent): void;
  onBlur(this: void, event?: FieldEvent): void;
}
