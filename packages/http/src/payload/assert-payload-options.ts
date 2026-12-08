import { Context, Schema } from "effect";
import type { HttpPayloadOptions } from "../types/payload.js";

function assertBodyOptions(model: unknown): void {
  if (Schema.isSchema(model)) {
    return;
  }
  if (typeof model !== "object" || model === null || !("model" in model)) {
    throw new TypeError("HTTP body requires a model");
  }
  if (!Schema.isSchema(model.model)) {
    throw new TypeError("HTTP body model must be an Effect schema");
  }
  if (
    "contentType" in model &&
    model.contentType !== undefined &&
    (typeof model.contentType !== "string" ||
      !/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(model.contentType))
  ) {
    throw new TypeError("HTTP body contentType must be a lowercase media type");
  }
  if (
    "parser" in model &&
    model.parser !== undefined &&
    typeof model.parser !== "function" &&
    typeof model.parser !== "symbol" &&
    !Context.isKey(model.parser)
  ) {
    throw new TypeError("HTTP body parser must be a DI token");
  }
}

export function assertPayloadOptions(value: unknown): asserts value is HttpPayloadOptions {
  if (typeof value !== "object" || value === null || Object.keys(value).length === 0) {
    throw new TypeError("HTTP payload requires at least one model");
  }
  for (const [location, model] of Object.entries(value)) {
    if (location === "body") {
      assertBodyOptions(model);
    } else if (location === "query" && !Schema.isSchema(model)) {
      if (
        typeof model !== "object" ||
        model === null ||
        !("model" in model) ||
        !Schema.isSchema(model.model) ||
        !("prepare" in model) ||
        typeof model.prepare !== "function"
      ) {
        throw new TypeError("HTTP query requires an Effect schema or a model and prepare function");
      }
    } else {
      if (location !== "path" && location !== "query" && location !== "header") {
        throw new TypeError(`Unknown HTTP payload location: ${location}`);
      }
      if (!Schema.isSchema(model)) {
        throw new TypeError(`HTTP ${location} model must be an Effect schema`);
      }
    }
  }
}
