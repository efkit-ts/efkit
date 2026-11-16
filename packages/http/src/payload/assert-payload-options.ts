import { Schema } from "effect";
import type { HttpPayloadOptions } from "../types/payload.js";

function assertBodyOptions(model: unknown): void {
  if (typeof model !== "object" || model === null || !("model" in model))
    throw new TypeError("HTTP body requires a model and contentType");
  if (!Schema.isSchema(model.model))
    throw new TypeError("HTTP body model must be an Effect schema");
  if (
    !("contentType" in model) ||
    typeof model.contentType !== "string" ||
    !/^(?:application\/(?:[a-z0-9!#$&^_.+-]+\+)?json|text\/plain)$/.test(model.contentType)
  )
    throw new TypeError("HTTP body contentType must be JSON or text/plain");
}

export function assertPayloadOptions(value: unknown): asserts value is HttpPayloadOptions {
  if (typeof value !== "object" || value === null || Object.keys(value).length === 0)
    throw new TypeError("HTTP payload requires at least one model");
  for (const [location, model] of Object.entries(value)) {
    if (location === "body") {
      assertBodyOptions(model);
    } else {
      if (location !== "path" && location !== "query" && location !== "header")
        throw new TypeError(`Unknown HTTP payload location: ${location}`);
      if (!Schema.isSchema(model))
        throw new TypeError(`HTTP ${location} model must be an Effect schema`);
    }
  }
}
