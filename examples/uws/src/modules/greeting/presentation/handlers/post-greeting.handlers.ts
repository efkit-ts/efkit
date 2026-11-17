import { Payload, Post } from "@effex/http";
import { Operation, Response } from "@effex/schema";
import { HttpServerResponse } from "effect/http";
import { GreetingService } from "../../application/services/greeting.service.js";
import { GreetingBody } from "../models/greeting-body.models.js";
import { GreetingResponse } from "../models/greeting-response.models.js";
import type { HttpEventHandler, HttpPayloadContext } from "@effex/http";

const input = { body: { model: GreetingBody, contentType: "application/json" } };

@Post("/")
@Payload(input)
@Operation({ operationId: "postGreeting", summary: "Greet a name from a JSON body" })
@Response(200, { model: GreetingResponse, description: "Greeting message" })
export class PostGreetingHandler implements HttpEventHandler<
  HttpPayloadContext<typeof input>,
  HttpServerResponse.HttpServerResponse
> {
  constructor(private readonly greetings: GreetingService) {}

  handle(context: HttpPayloadContext<typeof input>) {
    return HttpServerResponse.jsonUnsafe({
      message: this.greetings.execute(context.payload.body.name),
    });
  }
}
