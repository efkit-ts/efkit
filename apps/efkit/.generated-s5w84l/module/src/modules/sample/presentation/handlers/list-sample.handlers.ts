import { Get } from "@efkit/http";
import { HttpServerResponse } from "effect/http";

@Get("/sample")
export class ListSampleHandler {
  handle() {
    return HttpServerResponse.text("sample");
  }
}
