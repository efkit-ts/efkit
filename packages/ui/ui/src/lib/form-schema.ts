import type { StandardSchema } from "effect";
import type { Validation } from "effect/ui";
import { JsonPointer, Schema } from "effect";
import type { FormFieldSpec } from "../types/form-internal.js";
import type { FormSchema } from "../types/form.js";
import { formValues } from "./form-values.js";

function messageOf(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "string") {
    return error;
  }
  return String(error);
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === "object" || typeof value === "function") &&
    value !== null &&
    "then" in value &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

function hasStandard(schema: unknown): schema is StandardSchema.StandardSchemaV1 {
  return (
    (typeof schema === "object" || typeof schema === "function") &&
    schema !== null &&
    "~standard" in schema &&
    typeof (schema as { "~standard"?: { validate?: unknown } })["~standard"]?.validate ===
      "function"
  );
}

function normalize(schema: FormSchema): {
  readonly standard: StandardSchema.StandardSchemaV1<unknown, unknown>;
  readonly effect: Schema.Top | undefined;
} {
  if (hasStandard(schema)) {
    return {
      standard: schema as StandardSchema.StandardSchemaV1<unknown, unknown>,
      effect: Schema.isSchema(schema) ? schema : undefined,
    };
  }
  if (Schema.isSchema(schema)) {
    const wrapped = Schema.toStandardSchemaV1(schema as never) as StandardSchema.StandardSchemaV1<
      unknown,
      unknown
    >;
    return { standard: wrapped, effect: schema };
  }
  throw new Error("createForm needs an Effect Schema or a Standard Schema v1 schema");
}

function structFields(schema: unknown): Record<string, Schema.Top> | undefined {
  if (!Schema.isSchema(schema)) {
    return undefined;
  }
  const fields = (schema as { readonly fields?: unknown }).fields;
  return formValues.isPlainObject(fields) ? (fields as Record<string, Schema.Top>) : undefined;
}

function unwrapOptional(schema: Schema.Top): Schema.Top {
  if (!schema.ast.context?.isOptional) {
    return schema;
  }
  if (schema.ast._tag === "Union") {
    const types = schema.ast.types.filter((type) => type._tag !== "Undefined");
    if (types.length === 1) {
      return Schema.make(types[0] as never) as Schema.Top;
    }
  }
  const inner = (schema as { readonly schema?: unknown }).schema;
  if (Schema.isSchema(inner)) {
    return inner;
  }
  return schema;
}

function elementSchema(schema: Schema.Top): Schema.Top | undefined {
  if (schema.ast._tag !== "Arrays") {
    return undefined;
  }
  const value = (schema as { readonly value?: unknown }).value;
  if (Schema.isSchema(value)) {
    return value;
  }
  const ast = schema.ast as {
    readonly elements?: ReadonlyArray<unknown>;
    readonly rest?: ReadonlyArray<unknown>;
  };
  const element = ast.elements?.[0] ?? ast.rest?.[0];
  return element === undefined ? undefined : (Schema.make(element as never) as Schema.Top);
}

function schemaAt(root: Schema.Top, pointer: string): Schema.Top | undefined {
  const tokens = formValues.parsePointer(pointer);
  let current: Schema.Top | undefined = root;
  for (const token of tokens) {
    if (!current) {
      return undefined;
    }
    current = unwrapOptional(current);
    const fields = structFields(current);
    if (fields) {
      if (!Object.hasOwn(fields, token)) {
        return undefined;
      }
      current = fields[token]!;
      continue;
    }
    const element = elementSchema(current);
    if (element) {
      current = element;
      continue;
    }
    return undefined;
  }
  return current;
}

function isContainerSchema(schema: Schema.Top): boolean {
  const unwrapped = unwrapOptional(schema);
  if (structFields(unwrapped)) {
    return true;
  }
  const element = elementSchema(unwrapped);
  if (!element) {
    return false;
  }
  const elementUnwrapped = unwrapOptional(element);
  return Boolean(structFields(elementUnwrapped)) || elementUnwrapped.ast._tag === "Arrays";
}

function isArraySchema(schema: Schema.Top | undefined): boolean {
  if (!schema) {
    return false;
  }
  const unwrapped = unwrapOptional(schema);
  if (unwrapped.ast._tag === "Arrays") {
    return true;
  }
  if (unwrapped.ast._tag === "Union") {
    return (unwrapped.ast.types ?? []).some((type) => {
      try {
        return isArraySchema(Schema.make(type as never) as Schema.Top);
      } catch {
        return false;
      }
    });
  }
  return false;
}

function isArrayAt(effectSchema: Schema.Top | undefined, pointer: string): boolean {
  return isArraySchema(effectSchema ? schemaAt(effectSchema, pointer) : undefined);
}

function leafPointers(effectSchema: Schema.Top | undefined): string[] {
  if (!effectSchema) {
    return [];
  }
  const found: string[] = [];
  const visit = (schema: Schema.Top, pointer: string): void => {
    const unwrapped = unwrapOptional(schema);
    const fields = structFields(unwrapped);
    if (fields) {
      for (const [key, field] of Object.entries(fields)) {
        visit(field, `${pointer}/${JsonPointer.escapeToken(key)}`);
      }
      return;
    }
    if (unwrapped.ast._tag === "Arrays") {
      if (!isContainerSchema(unwrapped) && pointer !== "") {
        found.push(pointer);
      }
      return;
    }
    if (pointer !== "") {
      found.push(pointer);
    }
  };
  visit(effectSchema, "");
  return [...new Set(found)];
}

function kindOf(ast: {
  readonly _tag: string;
  readonly types?: ReadonlyArray<any>;
  readonly literal?: unknown;
}): "string" | "array" | "other" {
  switch (ast._tag) {
    case "String":
      return "string";
    case "Literal": {
      return typeof ast.literal === "string" ? "string" : "other";
    }
    case "Arrays":
      return "array";
    case "Union": {
      const kinds = (ast.types ?? []).map(kindOf);
      if (kinds.includes("string")) {
        return "string";
      }
      if (kinds.includes("array")) {
        return "array";
      }
      return "other";
    }
    default:
      return "other";
  }
}

function decode(
  schema: Schema.Top,
  value: unknown,
  all = false,
):
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly message: string } {
  try {
    const result = Schema.decodeUnknownResult(
      schema as never,
      all ? { errors: "all" } : undefined,
    )(value);
    if (result._tag === "Success") {
      return { ok: true, value: result.success };
    }
    return { ok: false, message: result.failure.message };
  } catch (error) {
    return { ok: false, message: messageOf(error) };
  }
}

const defaultEmpty = (value: unknown): boolean =>
  value === undefined ||
  ((typeof value === "string" || Array.isArray(value)) && value.length === 0);

function fieldSpec(
  effectSchema: Schema.Top | undefined,
  pointer: string,
  all = false,
): FormFieldSpec {
  const schema = effectSchema ? schemaAt(effectSchema, pointer) : undefined;
  if (!schema || isContainerSchema(schema)) {
    return { isEmpty: defaultEmpty };
  }
  const optional = Boolean(schema.ast.context?.isOptional);
  const encoded = (() => {
    try {
      return Schema.toEncoded(schema as never) as Schema.Top;
    } catch {
      return schema;
    }
  })();
  const kind = kindOf(encoded.ast as never);
  let required: string | undefined;
  if (!optional) {
    const probe = kind === "string" ? "" : kind === "array" ? [] : undefined;
    if (probe !== undefined) {
      const result = decode(schema, probe);
      if (!result.ok) {
        required =
          Schema.resolveAnnotationsKey(schema as never)?.messageMissingKey ??
          result.message ??
          "Required";
      }
    }
  }
  const messages = (value: unknown): string[] => {
    const result = decode(schema, value, all);
    if (result.ok) {
      return [];
    }
    return all ? result.message.split("\n").filter((line) => line.length > 0) : [result.message];
  };
  const ruleCount = all ? Math.max(1, (schema.ast.checks?.length ?? 0) + 1) : 1;
  const rules: ReadonlyArray<Validation.Rule<unknown, unknown>> | undefined =
    kind === "array"
      ? undefined
      : Array.from({ length: ruleCount }, (_, index) => [
          (value: unknown) => messages(value).length <= index,
          (value: unknown) => messages(value)[index] ?? "",
        ]);
  return {
    ...(required !== undefined && { required }),
    ...(rules !== undefined && { rules }),
    isEmpty: defaultEmpty,
  };
}

function issuePointer(path: StandardSchema.StandardSchemaV1.Issue["path"]): string {
  if (!path || path.length === 0) {
    return "";
  }
  const tokens = path.map((segment) => {
    const key =
      typeof segment === "object" && segment !== null && "key" in segment
        ? (segment as { readonly key: PropertyKey }).key
        : (segment as PropertyKey);
    return String(key);
  });
  return `/${tokens.map((token) => JsonPointer.escapeToken(token)).join("/")}`;
}

/** Schema normalization, field introspection and Standard Schema helpers for the form. */
export const formSchema = {
  messageOf,
  isPromiseLike,
  normalize,
  structFields,
  schemaAt,
  isContainerSchema,
  isArrayAt,
  leafPointers,
  fieldSpec,
  issuePointer,
} as const;
