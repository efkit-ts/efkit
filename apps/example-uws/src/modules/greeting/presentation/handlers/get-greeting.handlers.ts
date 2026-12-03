import type { HttpEventHandler, HttpPayloadContext } from "@effex/http";
import { serviceKey } from "@effex/core";
import { Get } from "@effex/http";
import { Operation } from "@effex/schema";
import { Payload, Response } from "@effex/schema/http";
import { HttpServerResponse } from "effect/http";
import { GreetingService } from "../../application/services/greeting.service.js";
import { GreetingQuery } from "../models/greeting-query.models.js";
import { GreetingResponse } from "../models/greeting-response.models.js";

const input = { query: GreetingQuery };

@Get("/")
@Payload(input)
@Operation({ operationId: "getGreeting", summary: "Greet a name from query parameters" })
@Response(200, GreetingResponse)
export class GetGreetingHandler implements HttpEventHandler<
  HttpPayloadContext<typeof input>,
  HttpServerResponse.HttpServerResponse
> {
  *handle(context: HttpPayloadContext<typeof input>) {
    const name = context.payload.query.name?.[0] ?? "Effex";
    const greetings = yield* serviceKey(GreetingService);
    return HttpServerResponse.jsonUnsafe({ message: greetings.execute(name) });
  }
}
