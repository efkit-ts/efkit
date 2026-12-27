import type { StandardSchema } from "effect";
import { Effect, Result } from "effect";
import type { FieldError, Form, FormOutput, FormSchema, FormValues } from "./types.js";
import { formEffect } from "./form-effect.js";
import { FormInvalid } from "./form-invalid.js";
import { formSchema } from "./form-schema.js";
import { formValues } from "./form-values.js";

export interface FormParseHost {
  readonly standard: StandardSchema.StandardSchemaV1<unknown, unknown>;
  readonly schemaPointers: readonly string[];
  readonly values: () => unknown;
  readonly removed: () => string[];
  readonly pointerOrder: () => readonly string[];
  readonly rejected: Map<string, readonly string[]>;
  readonly fieldsHas: (pointer: string) => boolean;
  readonly registerPointer: (pointer: string) => void;
  readonly setSubmitted: () => void;
  readonly addTried: (pointer: string) => void;
  readonly startChecks: () => void;
  readonly pendingChecks: () => Promise<void>[];
  readonly refresh: () => void;
  readonly isRemovedPointer: (pointer: string) => boolean;
  readonly collectErrors: (pointers: readonly string[]) => FieldError[];
}

/** Final Standard Schema validation and issue mapping for one form instance. */
export function createFormParse<S extends FormSchema>(host: FormParseHost) {
  function isFormFieldPointer(pointer: string): boolean {
    if (pointer === "") {
      return false;
    }
    if (host.fieldsHas(pointer) || host.schemaPointers.includes(pointer)) {
      return true;
    }
    return formValues.leafPointers(host.values()).includes(pointer);
  }

  function mapCompactedPointer(pointer: string): string {
    const tokens = formValues.parsePointer(pointer);
    const removedSet = new Set(host.removed());
    const mapped: string[] = [];
    let node: unknown = host.values();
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
        host.setSubmitted();
        for (const pointer of host.pointerOrder()) {
          if (!host.isRemovedPointer(pointer)) {
            host.addTried(pointer);
          }
        }
        host.startChecks();
        host.refresh();
        const pending = host.pendingChecks();
        if (pending.length > 0) {
          yield* Effect.promise(() => Promise.all(pending));
        }
        host.refresh();
        const pointers = host.pointerOrder().filter((pointer) => !host.isRemovedPointer(pointer));
        const fieldErrors = host.collectErrors(pointers);
        if (fieldErrors.length > 0) {
          return yield* Effect.fail(
            new FormInvalid<FormValues<S>>({
              message: "The form is invalid",
              values: formValues.clone(host.values()) as FormValues<S>,
              errors: fieldErrors,
            }),
          );
        }
        const activeValues = formValues.compact(host.values(), new Set(host.removed()));
        const validation = Effect.suspend(() => {
          try {
            const result = host.standard["~standard"].validate(activeValues);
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
              values: formValues.clone(host.values()) as FormValues<S>,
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
              host.rejected.set(pointer, errors);
              host.registerPointer(pointer);
              changed = true;
            }
          }
          if (changed) {
            host.refresh();
          }
          const errors: FieldError[] = [...grouped].map(([path, errors]) => ({
            path,
            errors,
          }));
          return yield* Effect.fail(
            new FormInvalid<FormValues<S>>({
              message: "The form is invalid",
              values: formValues.clone(host.values()) as FormValues<S>,
              errors,
            }),
          );
        }
        return result.value as FormOutput<S>;
      }),
    );
    return formEffect(effect);
  }

  return { parse };
}
