import { Get } from "@effex/http";
import { HttpServerResponse } from "effect/http";
import { GreetingService } from "../../application/services/greeting.service.js";
import type { EventHandler } from "@effex/events";
import type { HttpEventContext } from "@effex/http";

@Get("/")
export class GetGreetingHandler implements EventHandler<HttpEventContext> {
  constructor(private readonly greetings: GreetingService) {}

  handle(context: HttpEventContext) {
    const names = context.query["name"];
    const name = typeof names === "string" ? names : (names?.[0] ?? "Effex");
    return HttpServerResponse.jsonUnsafe({ message: this.greetings.execute(name) });
  }
}
