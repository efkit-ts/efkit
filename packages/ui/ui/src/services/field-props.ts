import type { FieldEvent, FileOptions, RadioOptions } from "../types/form.js";
import { readFieldValue } from "../lib/field-event.js";

type SetValue = (path: string, value: unknown) => void;
type Validate = (path: string) => boolean;

/** Builds the props for one control family of a field. */
export function getFieldProps(
  path: string,
  readValue: () => unknown,
  setValue: SetValue,
  validate: Validate,
  kind = "controlled",
  options?: RadioOptions | FileOptions,
): unknown {
  const value = readValue();
  const onBlur = () => validate(path);
  if (kind === "controlled") {
    return {
      name: path,
      value,
      onChange: (next: unknown) => setValue(path, next),
      onBlur,
    };
  }
  if (kind === "input:checkbox") {
    return {
      name: path,
      type: "checkbox",
      checked: Boolean(value),
      onChange: (event: FieldEvent) => setValue(path, readFieldValue(event)),
      onBlur,
    };
  }
  if (kind === "input:radio") {
    const radio = options as RadioOptions | undefined;
    return {
      name: path,
      type: "radio",
      value: radio?.value ?? "",
      checked: value === radio?.value,
      onChange: (event: FieldEvent) => {
        const target = event.currentTarget ?? event.target;
        const checked =
          target !== null && typeof target === "object"
            ? (target as { readonly checked?: unknown }).checked
            : undefined;
        if (checked === false) {
          return;
        }
        const targetValue =
          target !== null && typeof target === "object"
            ? (target as { readonly value?: unknown }).value
            : undefined;
        setValue(path, typeof targetValue === "string" ? targetValue : (radio?.value ?? ""));
      },
      onBlur,
    };
  }
  if (kind === "input:file") {
    const file = options as FileOptions | undefined;
    const multiple = file?.multiple;
    return {
      name: path,
      type: "file",
      ...(multiple !== undefined && { multiple }),
      onChange: (event: FieldEvent) => setValue(path, readFieldValue(event, multiple === true)),
      onBlur,
    };
  }
  if (kind === "input:hidden") {
    return { name: path, type: "hidden", value };
  }
  if (kind === "textarea") {
    return {
      name: path,
      value,
      onInput: (event: FieldEvent) => setValue(path, readFieldValue(event)),
      onBlur,
    };
  }
  if (kind === "select") {
    return {
      name: path,
      value,
      onChange: (event: FieldEvent) => setValue(path, readFieldValue(event)),
      onBlur,
    };
  }
  if (kind === "select:multiple") {
    return {
      name: path,
      value,
      multiple: true,
      onChange: (event: FieldEvent) => setValue(path, readFieldValue(event, true)),
      onBlur,
    };
  }
  if (kind === "input" || kind.startsWith("input:")) {
    const type = kind === "input" ? "text" : kind.slice("input:".length);
    return {
      name: path,
      type,
      value,
      onInput: (event: FieldEvent) => setValue(path, readFieldValue(event)),
      onBlur,
    };
  }
  throw new Error(`Unknown field props kind: ${kind}`);
}
