import type { FieldEvent } from "../types/form.js";

function property(target: unknown, key: string): unknown {
  return target !== null && typeof target === "object"
    ? (target as Record<string, unknown>)[key]
    : undefined;
}

function text(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }
  return "";
}

function label(target: unknown, key: string): string {
  const value = property(target, key);
  return typeof value === "string" ? value.toLowerCase() : "";
}

/** Reads the control value from a native `input`, `change` or `blur` event without global DOM constructors. */
export function readFieldValue(event: FieldEvent, multiple = false): unknown {
  const target = event.currentTarget ?? event.target ?? null;
  if (!target) {
    return undefined;
  }
  const tag = label(target, "tagName");
  const type = label(target, "type");
  if (tag === "input") {
    if (type === "checkbox") {
      return Boolean(property(target, "checked"));
    }
    if (type === "radio") {
      return property(target, "checked") ? text(property(target, "value")) : undefined;
    }
    if (type === "file") {
      const files = property(target, "files");
      if (multiple) {
        return files !== null &&
          typeof files === "object" &&
          typeof (files as ArrayLike<unknown>).length === "number"
          ? Array.from(files as ArrayLike<unknown>)
          : [];
      }
      return files !== null &&
        typeof files === "object" &&
        typeof (files as ArrayLike<unknown>).length === "number"
        ? (files as ArrayLike<unknown>)[0]
        : undefined;
    }
    return text(property(target, "value"));
  }
  if (tag === "textarea") {
    return text(property(target, "value"));
  }
  if (tag === "select") {
    if (multiple) {
      const selected = property(target, "selectedOptions");
      if (
        selected !== null &&
        typeof selected === "object" &&
        Symbol.iterator in (selected as object)
      ) {
        return Array.from(selected as Iterable<unknown>).map((option) =>
          text(property(option, "value")),
        );
      }
      const options = property(target, "options");
      if (Array.isArray(options)) {
        return options
          .filter((option) => Boolean(property(option, "selected")))
          .map((option) => text(property(option, "value")));
      }
      const value = property(target, "value");
      return Array.isArray(value) ? value.map(text) : [];
    }
    return text(property(target, "value"));
  }
  const value = property(target, "value");
  return value;
}
