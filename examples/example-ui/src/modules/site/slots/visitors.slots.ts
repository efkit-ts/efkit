import type { SlotModule } from "@efkit/ui-platform";
import { serviceKey, UseModule } from "@efkit/core";
import { Slot } from "@efkit/ui-platform";
import { Visitors } from "../components/visitors.tsrx";
import { VisitorsService } from "../services/visitors.service.js";
import { SiteModule } from "../site.module.js";

/** An island in the footer: its own module, its own service, on every page. Each render is a visit. */
@Slot(Visitors, "visitors")
@UseModule(SiteModule)
export class VisitorsSlot implements SlotModule<number> {
  *load() {
    const visitors = yield* serviceKey(VisitorsService);
    return yield* visitors.next();
  }
}
