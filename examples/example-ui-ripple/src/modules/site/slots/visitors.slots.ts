import type { SlotHandler } from "@efkit/ui-platform";
import { serviceKey } from "@efkit/core";
import { Slot } from "@efkit/ui-platform";
import { Visitors } from "../components/visitors.tsrx";
import { VisitorsService } from "../services/visitors.service.js";

/** An island in the footer: its own module, its own service, on every page. Each render is a visit. */
@Slot(Visitors, "visitors")
export class VisitorsSlot implements SlotHandler<number> {
  declare static readonly slot: () => string;

  *handle() {
    const visitors = yield* serviceKey(VisitorsService);
    return yield* visitors.next();
  }
}
