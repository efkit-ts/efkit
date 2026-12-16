import { UseModule } from "@efkit/core";
import { Page } from "@efkit/ui-platform";
import { Dashboard } from "../components/dashboard.tsrx";
import { DashboardModule } from "../dashboard.module.js";
import { DashboardRoute } from "../routes/dashboard.routes.js";

/** Its route is an `effect/ui` Route, so the page reads its query as the Schemas decode it. */
@Page(Dashboard, DashboardRoute.routes.Dashboard)
@UseModule(DashboardModule)
export class DashboardPage {}
