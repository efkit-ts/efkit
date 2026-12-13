import type { HttpServerRequest } from "effect/http";
import { BodyParser } from "../contracts/abstracts/body-parser.js";

export class NoneParser extends BodyParser {
  parse(request: HttpServerRequest.HttpServerRequest) {
    return request.text;
  }
}
