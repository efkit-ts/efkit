import type { HttpServerRequest } from "effect/http";
import { Effect } from "effect";
import { UrlParams } from "effect/http";
import { BodyParser } from "../contracts/abstracts/body-parser.js";

export class FormBodyParser extends BodyParser {
  parse(request: HttpServerRequest.HttpServerRequest) {
    return request.urlParamsBody.pipe(Effect.map(UrlParams.toReadonlyRecord));
  }
}
