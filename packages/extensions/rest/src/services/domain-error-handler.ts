import type { EventErrorContext } from "@efkit/events";
import { SetMetadata } from "@efkit/core/extension";
import { eventMetadata } from "@efkit/events";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Schema from "effect/Schema";
import type { DomainError } from "../errors/domain-error.js";

const matches = Schema.is(
  Schema.Struct({
    _tag: Schema.Literal("DomainError"),
    code: Schema.String,
    details: Schema.optionalKey(Schema.String),
  }),
);

/** Register explicitly in `UseHttp({ errorHandlers: [...] })`. */
@SetMetadata(eventMetadata.errorMatch, { matches })
export class DomainErrorHandler {
  handle({ input }: EventErrorContext<DomainError>) {
    return HttpServerResponse.json(
      { error: { name: "DomainError", code: input.code, details: input.details } },
      { status: 422 },
    );
  }
}
