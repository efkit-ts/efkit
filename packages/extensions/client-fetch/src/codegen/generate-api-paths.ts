import type { ApiMethod } from "../types/api.js";
import { schemaToType } from "./schema-to-type.js";
import { typeName } from "./type-name.js";

type Json = Readonly<Record<string, unknown>>;

const methods = ["get", "post", "put", "patch", "delete"] as const satisfies readonly ApiMethod[];

const isJson = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const indent = (text: string) => text.replace(/^(?=.)/gm, "  ");

const name = (value: string) => (/^[A-Za-z_$][\w$]*$/.test(value) ? value : JSON.stringify(value));

function resolve(document: Json, value: unknown): Json {
  let current = value;
  for (
    let depth = 0;
    depth <= 20 && isJson(current) && typeof current["$ref"] === "string";
    depth++
  ) {
    const path = current["$ref"]
      .replace(/^#\//, "")
      .split("/")
      .map((part) => decodeURIComponent(part).replaceAll("~1", "/").replaceAll("~0", "~"));
    let next: unknown = document;
    for (const part of path) {
      next = isJson(next) ? next[part] : undefined;
    }
    if (next === undefined) {
      throw new TypeError(`Cannot resolve ${current["$ref"]}`);
    }
    current = next;
  }
  if (isJson(current) && typeof current["$ref"] === "string") {
    throw new TypeError(`Cannot resolve ${current["$ref"]}`);
  }
  return isJson(current) ? current : {};
}

/** The schema of the JSON media type of `content`, if it has one. */
function jsonSchema(content: unknown): unknown {
  if (!isJson(content)) {
    return undefined;
  }
  const type =
    Object.keys(content).find((item) => /^application\/([\w.+-]+\+)?json\b/.test(item)) ?? "*/*";
  const media = content[type];
  return isJson(media) ? (media["schema"] ?? {}) : undefined;
}

const object = (members: readonly string[]) => `{\n${indent(members.join("\n"))}\n}`;

/** One parameter location as `{ name: type }`, with the key optional unless a parameter is required. */
function located(parameters: readonly Json[], where: "path" | "query" | "header") {
  const matching = parameters.filter((parameter) => parameter["in"] === where);
  if (matching.length === 0) {
    return undefined;
  }
  const members = matching.map(
    (parameter) =>
      `${name(String(parameter["name"]))}${parameter["required"] === true || where === "path" ? "" : "?"}: ${schemaToType(parameter["schema"])};`,
  );
  const required = where === "path" || matching.some((parameter) => parameter["required"] === true);
  return { type: object(members), required };
}

function request(document: Json, parameters: readonly Json[], operation: Json) {
  const members: string[] = [];
  for (const [where, key] of [
    ["path", "path"],
    ["query", "query"],
    ["header", "headers"],
  ] as const) {
    const part = located(parameters, where);
    if (part) {
      members.push(`${key}${part.required ? "" : "?"}: ${part.type};`);
    }
  }
  const body = resolve(document, operation["requestBody"]);
  const schema = jsonSchema(body["content"]);
  if (schema !== undefined) {
    members.push(`body${body["required"] === true ? "" : "?"}: ${schemaToType(schema)};`);
  }
  return members.length === 0 ? undefined : object(members);
}

function responses(document: Json, operation: Json) {
  const entries = Object.entries(isJson(operation["responses"]) ? operation["responses"] : {});
  return object(
    entries.map(([status, response]) => {
      const schema = jsonSchema(resolve(document, response)["content"]);
      return `${JSON.stringify(status)}: ${schema === undefined ? "undefined" : schemaToType(schema)};`;
    }),
  );
}

function summary(operation: Json) {
  const text = [operation["summary"], operation["description"]].find(
    (item): item is string => typeof item === "string" && item.trim() !== "",
  );
  return text === undefined
    ? ""
    : `/** ${text.trim().split("\n")[0]!.replaceAll("*/", "* /")} */\n`;
}

/**
 * Writes TypeScript for an OpenAPI 3.0 or 3.1 document (already parsed from JSON): one type per
 * `components.schemas` entry and a `Paths` interface in the shape `fetchApi` reads (see
 * `ApiOperation`). Only `application/json` bodies are described, and only `get`, `post`, `put`,
 * `patch` and `delete`.
 */
export function generateApiPaths(document: unknown): string {
  if (!isJson(document) || !isJson(document["paths"])) {
    throw new TypeError("generateApiPaths needs an OpenAPI document with paths");
  }
  const root = document;
  const schemas =
    isJson(root["components"]) && isJson(root["components"]["schemas"])
      ? root["components"]["schemas"]
      : {};
  const types = Object.entries(schemas).map(
    ([schema, definition]) => `export type ${typeName(schema)} = ${schemaToType(definition)};`,
  );
  const paths = Object.entries(document["paths"]).map(([path, item]) => {
    const pathItem = resolve(root, item);
    const shared = (Array.isArray(pathItem["parameters"]) ? pathItem["parameters"] : []).map(
      (parameter) => resolve(root, parameter),
    );
    const operations = methods.flatMap((method) => {
      const operation = pathItem[method];
      if (!isJson(operation)) {
        return [];
      }
      const own = (Array.isArray(operation["parameters"]) ? operation["parameters"] : []).map(
        (parameter) => resolve(root, parameter),
      );
      const parameters = [
        ...shared.filter(
          (item) => !own.some((o) => o["in"] === item["in"] && o["name"] === item["name"]),
        ),
        ...own,
      ];
      const members = [
        ...(request(root, parameters, operation) === undefined
          ? []
          : [`request: ${request(root, parameters, operation)};`]),
        `responses: ${responses(root, operation)};`,
      ];
      return [`${summary(operation)}${method}: ${object(members)};`];
    });
    return `${JSON.stringify(path)}: ${object(operations)};`;
  });
  return [
    "// Generated by @efkit/client-fetch (generateApiPaths). Do not edit.",
    ...types,
    `export interface Paths ${object(paths)}`,
    "",
  ].join("\n");
}
