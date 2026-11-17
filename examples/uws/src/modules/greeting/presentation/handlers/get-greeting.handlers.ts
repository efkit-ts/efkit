import { Get, Payload } from "@effex/http";
import { Operation, Response } from "@effex/schema";
import { HttpServerResponse } from "effect/http";
import { GreetingService } from "../../application/services/greeting.service.js";
import { GreetingQuery } from "../models/greeting-query.models.js";
import { GreetingResponse } from "../models/greeting-response.models.js";
import type { HttpEventHandler, HttpPayloadContext } from "@effex/http";

const input = { query: GreetingQuery };

@Get("/")
@Payload(input)
@Operation({ operationId: "getGreeting", summary: "Greet a name from query parameters" })
@Response(200, { model: GreetingResponse, description: "Greeting message" })
export class GetGreetingHandler implements HttpEventHandler<
  HttpPayloadContext<typeof input>,
  HttpServerResponse.HttpServerResponse
> {
  constructor(private readonly greetings: GreetingService) {}

  handle(context: HttpPayloadContext<typeof input>) {
    const name = context.payload.query.name?.[0] ?? "Effex";
    return HttpServerResponse.jsonUnsafe({ message: this.greetings.execute(name) });
  }
}
