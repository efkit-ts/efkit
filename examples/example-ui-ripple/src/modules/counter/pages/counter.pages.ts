import type { PageHandler } from "@efkit/ui-platform";
import { serviceKey } from "@efkit/core";
import { Page } from "@efkit/ui-platform";
import { Counter } from "../components/counter.tsrx";
import { CounterService } from "../services/counter.service.js";

/** Loads the count on the server; the button changes it through a server action. */
@Page(Counter, "/")
export class CounterPage implements PageHandler<number> {
  *handle() {
    const counter = yield* serviceKey(CounterService);
    return counter.value;
  }
}
