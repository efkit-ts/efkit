import type { UiSlotModule } from "@efkit/ui-platform";
import { serviceKey, UseModule } from "@efkit/core";
import { Slot } from "@efkit/ui-platform";
import { VisitorsService } from "../../application/services/visitors.service.js";
import { SiteModule } from "../../site.module.js";
import { Visitors } from "../components/visitors.tsrx";

/** An island in the footer: its own module, its own service, on every page. */
@Slot(Visitors)
@UseModule(SiteModule)
export class VisitorsSlot implements UiSlotModule<number> {
  *load() {
    const visitors = yield* serviceKey(VisitorsService);
    return visitors.next();
  }
}
