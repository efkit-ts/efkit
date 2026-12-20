import { Sse } from "@efkit/http";

@Sse("/events", { interval: 1000 })
export class GreetingEventsHandler {
  async *handle() /* NOSONAR: SSE requires an AsyncIterable */ {
    for (let tick = 1; ; tick++) {
      yield { id: String(tick), event: "greeting", data: { tick } };
    }
  }
}
