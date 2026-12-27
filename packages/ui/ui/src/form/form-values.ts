import { JsonPointer } from "effect";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

const pointerCache = new Map<string, readonly string[]>();
const POINTER_CACHE_LIMIT = 2048;

function parsePointer(pointer: string): readonly string[] {
  const cached = pointerCache.get(pointer);
  if (cached !== undefined) {
    return cached;
  }
  if (pointer !== "" && !pointer.startsWith("/")) {
    throw new TypeError(`Invalid JSON Pointer ${JSON.stringify(pointer)}: it starts with "/"`);
  }
  if (/~(?![01])/.test(pointer)) {
    throw new TypeError(
      `Invalid JSON Pointer ${JSON.stringify(pointer)}: "~" escapes as "~0" or "~1"`,
    );
  }
  const tokens = pointer === "" ? [] : pointer.slice(1).split("/").map(JsonPointer.unescapeToken);
  if (pointerCache.size >= POINTER_CACHE_LIMIT) {
    pointerCache.clear();
  }
  pointerCache.set(pointer, tokens);
  return tokens;
}

function formatPointer(tokens: readonly string[]): string {
  return tokens.length === 0
    ? ""
    : `/${tokens.map((token) => JsonPointer.escapeToken(token)).join("/")}`;
}

function isUnder(pointer: string, prefix: string): boolean {
  if (prefix === "") {
    return true;
  }
  return pointer === prefix || pointer.startsWith(`${prefix}/`);
}

function overlaps(left: string, right: string): boolean {
  return isUnder(left, right) || isUnder(right, left);
}

function getAt(root: unknown, tokens: readonly string[]): unknown {
  let current: unknown = root;
  for (const token of tokens) {
    if (current === null || current === undefined) {
      return undefined;
    }
    if (Array.isArray(current)) {
      const index = Number(token);
      if (!Number.isInteger(index) || index < 0) {
        return undefined;
      }
      current = current[index];
    } else if (typeof current === "object") {
      current = (current as Record<string, unknown>)[token];
    } else {
      return undefined;
    }
  }
  return current;
}

function getPointer(root: unknown, pointer: string): unknown {
  return getAt(root, parsePointer(pointer));
}

function setAt(root: unknown, tokens: readonly string[], value: unknown): unknown {
  const setNode = (node: unknown, index: number): unknown => {
    if (index === tokens.length) {
      return value;
    }
    const token = tokens[index]!;
    if (Array.isArray(node)) {
      const copy = node.slice();
      const position = Number(token);
      if (!Number.isInteger(position) || position < 0) {
        throw new TypeError(`Invalid array index ${JSON.stringify(token)} in JSON Pointer`);
      }
      copy[position] = setNode(node[position], index + 1);
      return copy;
    }
    if (isPlainObject(node)) {
      return {
        ...node,
        [token]: setNode(node[token], index + 1),
      };
    }
    const container: Record<string, unknown> | unknown[] = /^\d+$/.test(token) ? [] : {};
    if (Array.isArray(container)) {
      const position = Number(token);
      container[position] = setNode(undefined, index + 1);
      return container;
    }
    container[token] = setNode(undefined, index + 1);
    return container;
  };
  return setNode(root, 0);
}

function setPointer(root: unknown, pointer: string, value: unknown): unknown {
  return setAt(root, parsePointer(pointer), value);
}

function clone<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => clone(item)) as T;
  }
  if (isPlainObject(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clone(item)])) as T;
  }
  return value;
}

function equal(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) {
    return true;
  }
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => equal(item, right[index]));
  }
  if (isPlainObject(left) && isPlainObject(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    return (
      leftKeys.length === rightKeys.length &&
      leftKeys.every((key) => Object.hasOwn(right, key) && equal(left[key], right[key]))
    );
  }
  return false;
}

function allPointers(root: unknown): string[] {
  const found: string[] = [];
  const visit = (value: unknown, pointer: string): void => {
    if (Array.isArray(value)) {
      value.forEach((item, index) => {
        const child = `${pointer}/${index}`;
        found.push(child);
        visit(item, child);
      });
      return;
    }
    if (isPlainObject(value)) {
      for (const [key, item] of Object.entries(value)) {
        const child = `${pointer}/${JsonPointer.escapeToken(key)}`;
        found.push(child);
        visit(item, child);
      }
    }
  };
  visit(root, "");
  return found;
}

function isLeafArray(value: readonly unknown[]): boolean {
  return value.every((item) => !isPlainObject(item) && !Array.isArray(item));
}

function leafPointers(root: unknown): string[] {
  const found: string[] = [];
  const visit = (value: unknown, pointer: string): void => {
    if (Array.isArray(value)) {
      if (value.length === 0 || isLeafArray(value)) {
        if (pointer !== "") {
          found.push(pointer);
        }
      }
      value.forEach((item, index) => {
        const child = `${pointer}/${index}`;
        if (isPlainObject(item) || Array.isArray(item)) {
          visit(item, child);
        } else {
          found.push(child);
        }
      });
      return;
    }
    if (isPlainObject(value)) {
      for (const [key, item] of Object.entries(value)) {
        const child = `${pointer}/${JsonPointer.escapeToken(key)}`;
        if (isPlainObject(item) || Array.isArray(item)) {
          visit(item, child);
        } else {
          found.push(child);
        }
      }
      return;
    }
    if (pointer !== "") {
      found.push(pointer);
    }
  };
  visit(root, "");
  return [...new Set(found)];
}

function compact(root: unknown, removed: ReadonlySet<string>): unknown {
  const compactNode = (node: unknown, pointer: string): unknown => {
    if (Array.isArray(node)) {
      const result: unknown[] = [];
      node.forEach((item, index) => {
        const rowPointer = `${pointer}/${index}`;
        if (removed.has(rowPointer)) {
          return;
        }
        result.push(compactNode(item, rowPointer));
      });
      return result;
    }
    if (isPlainObject(node)) {
      const result: Record<string, unknown> = {};
      for (const [key, item] of Object.entries(node)) {
        const child = `${pointer}/${JsonPointer.escapeToken(key)}`;
        result[key] = compactNode(item, child);
      }
      return result;
    }
    return node;
  };
  return compactNode(root, "");
}

function assignPartial(
  target: Record<string, unknown> | unknown[],
  tokens: readonly string[],
  index: number,
  value: unknown,
): void {
  if (index === tokens.length) {
    return;
  }
  const token = tokens[index]!;
  const last = index === tokens.length - 1;
  if (Array.isArray(target)) {
    const position = Number(token);
    if (last) {
      target[position] = value;
      return;
    }
    const nextToken = tokens[index + 1]!;
    const container: Record<string, unknown> | unknown[] = /^\d+$/.test(nextToken) ? [] : {};
    target[position] = container;
    assignPartial(container, tokens, index + 1, value);
    return;
  }
  if (last) {
    target[token] = value;
    return;
  }
  const nextToken = tokens[index + 1]!;
  const container: Record<string, unknown> | unknown[] = /^\d+$/.test(nextToken) ? [] : {};
  target[token] = container;
  assignPartial(container, tokens, index + 1, value);
}

function subset(root: unknown, fields: readonly string[] | undefined): unknown {
  if (fields === undefined) {
    return root;
  }
  if (fields.length === 0) {
    return {};
  }
  const result: Record<string, unknown> | unknown[] = isPlainObject(root) ? {} : [];
  for (const field of fields) {
    const tokens = parsePointer(field);
    if (tokens.length === 0) {
      return root;
    }
    assignPartial(result, tokens, 0, getAt(root, tokens));
  }
  return result;
}

function diffPointers(previous: unknown, next: unknown): string[] {
  const found: string[] = [];
  const visit = (left: unknown, right: unknown, pointer: string): void => {
    if (equal(left, right)) {
      return;
    }
    if (Array.isArray(left) && Array.isArray(right)) {
      if (left.length !== right.length) {
        found.push(pointer);
        return;
      }
      left.forEach((item, index) => visit(item, right[index], `${pointer}/${index}`));
      return;
    }
    if (isPlainObject(left) && isPlainObject(right)) {
      const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
      for (const key of keys) {
        visit(left[key], right[key], `${pointer}/${JsonPointer.escapeToken(key)}`);
      }
      return;
    }
    found.push(pointer);
  };
  visit(previous, next, "");
  return found;
}

/** JSON Pointer and nested control-value operations shared by the form implementation. */
export const formValues = {
  isPlainObject,
  parsePointer,
  formatPointer,
  isUnder,
  overlaps,
  getAt,
  getPointer,
  setAt,
  setPointer,
  clone,
  equal,
  allPointers,
  leafPointers,
  compact,
  subset,
  diffPointers,
} as const;
