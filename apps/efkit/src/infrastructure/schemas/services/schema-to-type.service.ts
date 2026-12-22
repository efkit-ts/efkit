import { typeName } from "./type-name.service.js";

const identifier = /^[A-Za-z_$][\w$]*$/;

const key = (name: string) => (identifier.test(name) ? name : JSON.stringify(name));

const indent = (text: string) => text.replace(/^(?=.)/gm, "  ");

const literal = (value: unknown) => (value === undefined ? "undefined" : JSON.stringify(value));

type Schema = Readonly<Record<string, unknown>>;

const isSchema = (value: unknown): value is Schema =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function parenthesize(type: string) {
  return /[|&]/.test(type) && !/^[{[(]/.test(type) ? `(${type})` : type;
}

function object(schema: Schema) {
  const properties = isSchema(schema["properties"]) ? schema["properties"] : {};
  const required = new Set(
    Array.isArray(schema["required"]) ? (schema["required"] as string[]) : [],
  );
  const members = Object.entries(properties).map(
    ([name, property]) =>
      `${key(name)}${required.has(name) ? "" : "?"}: ${schemaToType(property)};`,
  );
  const extra = schema["additionalProperties"];
  if (extra === true || isSchema(extra)) {
    members.push(`[name: string]: ${extra === true ? "unknown" : schemaToType(extra)};`);
  }
  if (members.length === 0) {
    return extra === false ? "Record<string, never>" : "Record<string, unknown>";
  }
  return `{\n${indent(members.join("\n"))}\n}`;
}

function typeOf(type: unknown, schema: Schema): string {
  switch (type) {
    case "string":
      return "string";
    case "number":
    case "integer":
      return "number";
    case "boolean":
      return "boolean";
    case "null":
      return "null";
    case "array": {
      if (Array.isArray(schema["prefixItems"])) {
        return `[${(schema["prefixItems"] as unknown[]).map((item) => schemaToType(item)).join(", ")}]`;
      }
      return `${parenthesize(schemaToType(schema["items"]))}[]`;
    }
    case "object":
      return object(schema);
    default:
      return "unknown";
  }
}

/** Prints a JSON Schema (as OpenAPI 3.0 or 3.1 writes it) as a TypeScript type. */
export function schemaToType(schema: unknown): string {
  if (!isSchema(schema)) {
    return "unknown";
  }
  const ref = schema["$ref"];
  if (typeof ref === "string") {
    const match = /^#\/components\/schemas\/(.+)$/.exec(ref);
    return match?.[1] === undefined ? "unknown" : typeName(decodeURIComponent(match[1]));
  }
  let type: string;
  if (Array.isArray(schema["enum"])) {
    type = schema["enum"].map(literal).join(" | ");
  } else if ("const" in schema) {
    type = literal(schema["const"]);
  } else if (Array.isArray(schema["allOf"])) {
    type = (schema["allOf"] as unknown[])
      .map((item) => parenthesize(schemaToType(item)))
      .join(" & ");
  } else if (Array.isArray(schema["oneOf"]) || Array.isArray(schema["anyOf"])) {
    const members = (schema["oneOf"] ?? schema["anyOf"]) as unknown[];
    type = members.map((item) => schemaToType(item)).join(" | ");
  } else if (Array.isArray(schema["type"])) {
    type = (schema["type"] as unknown[]).map((item) => typeOf(item, schema)).join(" | ");
  } else if (schema["type"] === undefined && isSchema(schema["properties"])) {
    type = object(schema);
  } else {
    type = typeOf(schema["type"], schema);
  }
  return schema["nullable"] === true ? `${type} | null` : type;
}
