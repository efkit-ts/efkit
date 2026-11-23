import type { HttpServerRequest } from "effect/http";
import { BodyParser } from "../contracts/abstracts/body-parser.js";

export class JsonBodyParser extends BodyParser {
  parse(request: HttpServerRequest.HttpServerRequest) {
    return request.json;
  }
}
