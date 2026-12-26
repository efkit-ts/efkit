import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import { BodyParser } from "../contracts/abstracts/body-parser.js";

export class JsonBodyParser extends BodyParser {
  parse(request: HttpServerRequest.HttpServerRequest) {
    return request.json;
  }
}
