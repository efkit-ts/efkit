import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import { BodyParser } from "../contracts/abstracts/body-parser.js";
import { webBody } from "../payload/web-body.js";

export class JsonBodyParser extends BodyParser {
  parse(request: HttpServerRequest.HttpServerRequest) {
    return webBody.supports(request) ? webBody.json(request) : request.json;
  }
}
