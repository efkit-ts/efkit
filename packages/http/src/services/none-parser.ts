import { BodyParser } from "../contracts/abstracts/body-parser.js";
import type { HttpServerRequest } from "effect/http";

export class NoneParser extends BodyParser {
  parse(request: HttpServerRequest.HttpServerRequest) {
    return request.text;
  }
}
