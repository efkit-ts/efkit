import type { HttpQuerySchema } from "@efkit/http";
import { Effect, Schema, SchemaIssue } from "effect";
import { UrlParams } from "effect/http";

const maxDepth = 8;
const nestedKey = /^(filter|page)((?:\[[^[\]]*\])+)$/;
const unsafeKey = new Set(["__proto__", "prototype", "constructor"]);
type QueryTree = { [key: string]: string | string[] | QueryTree };

function addValue(tree: QueryTree, path: readonly string[], value: string, array: boolean) {
  let node = tree;
  for (const key of path.slice(0, -1)) {
    const existing = node[key];
    if (existing === undefined) {
      const branch: QueryTree = Object.create(null);
      node[key] = branch;
      node = branch;
    } else if (typeof existing !== "string" && !Array.isArray(existing)) {
      node = existing;
    } else {
      throw new Error("Conflicting query parameter shapes");
    }
  }
  const key = path[path.length - 1]!;
  const previous = node[key];
  if (previous === undefined) {
    node[key] = array ? [value] : value;
  } else if (Array.isArray(previous)) {
    previous.push(value);
  } else if (typeof previous === "string") {
    node[key] = [previous, value];
  } else {
    throw new Error("Conflicting query parameter shapes");
  }
}

function expand(params: UrlParams.UrlParams) {
  const query: QueryTree = Object.create(null);
  for (const [key, value] of params.params) {
    if (typeof value !== "string") {
      continue;
    }
    if (key === "sort") {
      addValue(query, [key], value, false);
      continue;
    }
    if (!/^(?:filter|page|sort)(?:\[|\]|$)/.test(key)) {
      continue;
    }
    const match = nestedKey.exec(key);
    if (!match) {
      throw new Error("Invalid bracketed query parameter");
    }
    const parts = [...match[2]!.matchAll(/\[([^[\]]*)\]/g)].map((part) => part[1]!);
    const array = parts.at(-1) === "";
    if (parts.length > maxDepth) {
      throw new Error("Query nesting exceeds eight levels");
    }
    if (array) {
      parts.pop();
    }
    if (parts.length === 0 || parts.some((part) => !part || unsafeKey.has(part))) {
      throw new Error("Invalid bracketed query parameter");
    }
    addValue(query, [match[1]!, ...parts], value, array);
  }
  return query;
}

export const prepareListQuery: HttpQuerySchema["prepare"] = (params, request) =>
  Effect.try({
    try: () => {
      // Check raw escapes once; the router's forgiving URL parser has already decoded the values.
      const queryStart = request.originalUrl.indexOf("?");
      if (queryStart !== -1) {
        decodeURIComponent(request.originalUrl.slice(queryStart + 1).split("#", 1)[0]!);
      }
      return expand(UrlParams.fromInput(params));
    },
    catch: () =>
      new Schema.SchemaError(
        new SchemaIssue.InvalidValue({ expected: "valid REST query parameters" }),
      ),
  });
