import type { UiErrorMatch } from "../types/ui.js";

/** What `@ErrorPage` answers: a status, a class of statuses (`"4xx"`), an error class, or, omitted, any failure. */
export type UiErrorMatcher =
  | number
  | `${4 | 5}xx`
  | (abstract new (...args: never[]) => unknown)
  | undefined;

export function parseErrorMatcher(matcher: UiErrorMatcher): UiErrorMatch {
  if (matcher === undefined) {
    return { kind: "any" };
  }
  if (typeof matcher === "function") {
    return { kind: "type", type: matcher };
  }
  if (typeof matcher === "number") {
    if (!Number.isInteger(matcher) || matcher < 400 || matcher > 599) {
      throw new TypeError("@ErrorPage takes an error status, 400 to 599");
    }
    return { kind: "status", status: matcher };
  }
  const range = /^([45])xx$/.exec(matcher);
  if (!range) {
    throw new TypeError('@ErrorPage takes a status, "4xx", "5xx", an error class or nothing');
  }
  return { kind: "range", first: Number(range[1]) * 100 };
}
