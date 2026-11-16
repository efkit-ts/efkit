import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";
import { GreetingService } from "../../application/services/greeting.service.js";
import type { HttpRouter } from "effect/http";

export class GreetingRoutes {
  constructor(private readonly greetings: GreetingService) {}

  register(router: HttpRouter.HttpRouter): Effect.Effect<void> {
    return router.add("GET", "/", (request) =>
      Effect.sync(() => {
        const name = new URL(request.url, "http://localhost").searchParams.get("name") ?? "Effex";
        return HttpServerResponse.jsonUnsafe({ message: this.greetings.execute(name) });
      }),
    );
  }
}
