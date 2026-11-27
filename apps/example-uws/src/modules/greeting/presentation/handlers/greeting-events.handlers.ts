import { Sse } from "@effex/http";

@Sse("/events", { interval: 1000 })
export class GreetingEventsHandler {
  async *handle() {
    for (let tick = 1; ; tick++) {
      yield { id: String(tick), event: "greeting", data: { tick } };
    }
  }
}
