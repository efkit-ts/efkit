import * as Schema from "effect/Schema";
import type { HttpBodySchema } from "../types/payload.js";

export function bodySchema(body: HttpBodySchema | Schema.Constraint): HttpBodySchema {
  function isDescriptor(value: HttpBodySchema | Schema.Constraint): value is HttpBodySchema {
    return !Schema.isSchema(value);
  }
  return isDescriptor(body) ? body : { model: body };
}
