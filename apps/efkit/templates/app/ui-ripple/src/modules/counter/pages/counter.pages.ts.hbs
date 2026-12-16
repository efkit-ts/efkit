import type { PageModule } from "@efkit/ui-platform";
import { serviceKey, UseLayer } from "@efkit/core";
import { Page } from "@efkit/ui-platform";
import { CounterService } from "../services/counter.service.js";
import { Counter } from "../components/counter.tsrx";

/** Provides the counter service to its own module, which its server action reads. */
@Page(Counter, "/counter")
@UseLayer(CounterService)
export class CounterPage implements PageModule<number> {
  *load() {
    const counter = yield* serviceKey(CounterService);
    return counter.value;
  }
}
