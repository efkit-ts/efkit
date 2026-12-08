import { search } from "jmespath";

function expressionEnd(template: string, start: number): number {
  let depth = 1;
  let quote: string | undefined;
  for (let index = start + 1; index < template.length; index++) {
    const character = template[index];
    if (quote !== undefined) {
      if (character === "\\") {
        index++;
      } else if (character === quote) {
        quote = undefined;
      }
    } else if (character === '"' || character === "'" || character === "`") {
      quote = character;
    } else if (character === "{") {
      depth++;
    } else if (character === "}" && --depth === 0) {
      return index;
    }
  }
  return -1;
}

function stringify(value: unknown): string {
  if (typeof value !== "object" || value === null) {
    if (typeof value === "function") {
      throw new TypeError("Cannot format a function as JSON");
    }
    return String(value);
  }
  const json = JSON.stringify(value);
  if (json === undefined) {
    throw new TypeError("Cannot format value as JSON");
  }
  return json;
}

export function format(
  template: string,
  entity: object,
  options?: { readonly missing?: "empty" | "preserve" | "throw" },
): string {
  const missing = options?.missing ?? "empty";
  if (missing !== "empty" && missing !== "preserve" && missing !== "throw") {
    throw new TypeError(`Invalid missing-value behavior: ${String(missing)}`);
  }

  const first = template.indexOf("{");
  if (first === -1) {
    return template;
  }

  let output = "";
  let offset = 0;
  for (let start = first; start !== -1; start = template.indexOf("{", offset)) {
    const end = expressionEnd(template, start);
    if (end === -1) {
      break;
    }
    const placeholder = template.slice(start, end + 1);
    const expression = template.slice(start + 1, end);
    output += template.slice(offset, start);
    offset = end + 1;
    if (!expression.trim()) {
      output += placeholder;
      continue;
    }
    const value: unknown = search(entity, expression);
    if (value === undefined || value === null) {
      if (missing === "throw") {
        throw new Error(`Missing value for placeholder "${expression}"`);
      }
      output += missing === "preserve" ? placeholder : "";
    } else {
      output += stringify(value);
    }
  }
  return output + template.slice(offset);
}
