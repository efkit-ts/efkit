import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as Effect from "effect/Effect";
import * as UrlParams from "effect/http/UrlParams";
import { BodyParser } from "../contracts/abstracts/body-parser.js";

export class FormBodyParser extends BodyParser {
  parse(request: HttpServerRequest.HttpServerRequest) {
    return request.urlParamsBody.pipe(Effect.map(UrlParams.toReadonlyRecord));
  }
}
