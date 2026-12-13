import { FormBodyParser } from "../services/form-body-parser.js";
import { JsonBodyParser } from "../services/json-body-parser.js";
import { NoneParser } from "../services/none-parser.js";

const json = new JsonBodyParser();
const text = new NoneParser();
const form = new FormBodyParser();

export function builtInParser(contentType: string | undefined) {
  if (
    contentType === "application/json" ||
    /^application\/[a-z0-9!#$&^_.+-]+\+json$/.test(contentType ?? "")
  ) {
    return json;
  }
  if (contentType === "text/plain") {
    return text;
  }
  if (contentType === "application/x-www-form-urlencoded") {
    return form;
  }
  return undefined;
}
