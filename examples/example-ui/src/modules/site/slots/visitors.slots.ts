import type { UiSlotModule } from "@efkit/ui-platform";
import { serviceKey, UseModule } from "@efkit/core";
import { Slot } from "@efkit/ui-platform";
import { Visitors } from "../components/visitors.tsrx";
import { VisitorsService } from "../services/visitors.service.js";
import { SiteModule } from "../site.module.js";

/** An island in the footer: its own module, its own service, on every page. Each render is a visit. */
@Slot(Visitors)
@UseModule(SiteModule)
export class VisitorsSlot implements UiSlotModule<number> {
  *load() {
    const visitors = yield* serviceKey(VisitorsService);
    return yield* visitors.next();
  }
}
