import type { EventErrorContext } from "@efkit/events";
import { SetMetadata } from "@efkit/core/extension";
import { eventMetadata } from "@efkit/events";
import { HttpServerResponse } from "effect/http";
import { BusinessError } from "../errors/business-error.js";

@SetMetadata(eventMetadata.errorMatch, {
  matches: (input: unknown) => input instanceof BusinessError,
})
export class BusinessErrorHandler {
  handle({ input }: EventErrorContext<BusinessError>) {
    const { name, code, details } = input;
    return HttpServerResponse.json({ error: { name, code, details } }, { status: 422 });
  }
}
