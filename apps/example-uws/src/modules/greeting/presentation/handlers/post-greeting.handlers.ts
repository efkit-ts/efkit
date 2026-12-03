import type { HttpEventHandler, HttpPayloadContext } from "@effex/http";
import { serviceKey } from "@effex/core";
import { Post } from "@effex/http";
import { Operation } from "@effex/schema";
import { Payload, Response } from "@effex/schema/http";
import { HttpServerResponse } from "effect/http";
import { GreetingService } from "../../application/services/greeting.service.js";
import { GreetingBody } from "../models/greeting-body.models.js";
import { GreetingResponse } from "../models/greeting-response.models.js";

const input = { body: { model: GreetingBody, contentType: "application/json" } };

@Post("/")
@Payload(input)
@Operation({ operationId: "postGreeting", summary: "Greet a name from a JSON body" })
@Response(200, GreetingResponse)
export class PostGreetingHandler implements HttpEventHandler<
  HttpPayloadContext<typeof input>,
  HttpServerResponse.HttpServerResponse
> {
  *handle(context: HttpPayloadContext<typeof input>) {
    const greetings = yield* serviceKey(GreetingService);
    return HttpServerResponse.jsonUnsafe({
      message: greetings.execute(context.payload.body.name),
    });
  }
}
