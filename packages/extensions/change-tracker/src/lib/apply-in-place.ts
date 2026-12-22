import { JsonPointer } from "effect";
import { clone } from "./clone.js";
import { pointerTokens } from "./pointer-tokens.js";

const index = /^(0|[1-9]\d*)$/;

/** One JSON Patch operation whose value is any value a tracked entity may hold. */
export interface InPlaceOperation {
  readonly op: "add" | "replace" | "remove";
  readonly path: string;
  readonly value?: unknown;
}

/**
 * Applies one `add`, `replace` or `remove` operation to `document` where it
 * stands. Only the parent of the target changes, so every other container keeps
 * its identity and the proxies that wrap them stay valid.
 */
export function applyInPlace(document: object, operation: InPlaceOperation): void {
  const tokens = pointerTokens(operation.path);
  const last = tokens.at(-1);
  if (last === undefined) {
    throw new TypeError(`Cannot ${operation.op} the root of a tracked entity`);
  }
  let parent = document;
  let at = "";
  for (const token of tokens.slice(0, -1)) {
    at += `/${JsonPointer.escapeToken(token)}`;
    parent = childOf(parent, token, at);
  }
  if (Array.isArray(parent)) {
    const position = last === "-" ? parent.length : indexOf(last, operation.path);
    if (position > parent.length || (operation.op !== "add" && position === parent.length)) {
      throw new Error(`No element at ${operation.path}`);
    }
    if (operation.op === "add") {
      parent.splice(position, 0, valueOf(operation));
    } else if (operation.op === "replace") {
      parent[position] = valueOf(operation);
    } else {
      parent.splice(position, 1);
    }
    return;
  }
  if (operation.op !== "add" && !Object.hasOwn(parent, last)) {
    throw new Error(`No value at ${operation.path}`);
  }
  if (operation.op === "remove") {
    delete (parent as Record<string, unknown>)[last];
  } else {
    (parent as Record<string, unknown>)[last] = valueOf(operation);
  }
}

/** The container below `parent` at `token`, which must exist. */
function childOf(parent: object, token: string, at: string): object {
  let node: unknown;
  if (Array.isArray(parent)) {
    node = index.test(token) && Number(token) < parent.length ? parent[Number(token)] : undefined;
  } else {
    node = Object.hasOwn(parent, token) ? (parent as Record<string, unknown>)[token] : undefined;
  }
  if (node === null || typeof node !== "object") {
    throw new Error(`No value at ${at}`);
  }
  return node;
}

function indexOf(token: string, path: string): number {
  if (!index.test(token)) {
    throw new TypeError(`Invalid array index in JSON Pointer ${JSON.stringify(path)}`);
  }
  return Number(token);
}

function valueOf(operation: InPlaceOperation): unknown {
  return operation.op === "remove" ? undefined : clone(operation.value);
}
