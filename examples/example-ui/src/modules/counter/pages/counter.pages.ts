import type { UiPageModule } from "@efkit/ui-platform";
import { serviceKey, UseModule } from "@efkit/core";
import { Page } from "@efkit/ui-platform";
import { Counter } from "../components/counter.tsrx";
import { CounterModule } from "../counter.module.js";
import { CounterService } from "../services/counter.service.js";

/** Loads the count on the server; the button changes it through a server action. */
@Page(Counter, "/counter")
@UseModule(CounterModule)
export class CounterPage implements UiPageModule<number> {
  *load() {
    const counter = yield* serviceKey(CounterService);
    return counter.value;
  }
}
