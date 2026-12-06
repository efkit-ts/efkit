import { serviceKey } from "@efkit/core";
import { Post, type HttpPayloadContext } from "@efkit/http";
import { Model } from "@efkit/schema";
import { Payload } from "@efkit/schema/http";
import { Schema } from "effect";
import { HttpServerResponse } from "effect/http";
import { GreetingService } from "../../application/services/greeting.service.js";

class GreetingBody extends Model<GreetingBody>("GreetingBody")({
  name: Schema.String.check(Schema.isMinLength(1)),
}) {}

const input = { body: { model: GreetingBody, contentType: "application/json" } };

@Post("/greeting")
@Payload(input)
export class GreetingHandler {
  *handle(context: HttpPayloadContext<typeof input>) {
    const greetings = yield* serviceKey(GreetingService);
    return HttpServerResponse.jsonUnsafe({ message: greetings.greet(context.payload.body.name) });
  }
}
