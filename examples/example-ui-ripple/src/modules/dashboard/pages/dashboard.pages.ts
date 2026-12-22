import type { PageHandler } from "@efkit/ui-platform";
import { serviceKey } from "@efkit/core";
import { Page } from "@efkit/ui-platform";
import { Dashboard } from "../components/dashboard.tsrx";
import { DashboardRoute } from "../routes/dashboard.routes.js";
import { DashboardService } from "../services/dashboard.service.js";

/**
 * Its route is an `effect/ui` Route, so the page reads its query as the Schemas decode it; its
 * `handle()` loads the stats in the module's scope.
 */
@Page(Dashboard, DashboardRoute.routes.Dashboard)
export class DashboardPage implements PageHandler<ReturnType<DashboardService["stats"]>> {
  *handle() {
    const dashboard = yield* serviceKey(DashboardService);
    return dashboard.stats();
  }
}
