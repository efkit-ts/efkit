import { BodyParser } from "../contracts/abstracts/body-parser.js";
import type { HttpServerRequest } from "effect/http";

export class JsonBodyParser extends BodyParser {
  parse(request: HttpServerRequest.HttpServerRequest) {
    return request.json;
  }
}
