import { UseModule } from "@efkit/core";
import { Page } from "@efkit/ui-platform";
import { Dashboard } from "../components/dashboard.tsrx";
import { DashboardModule } from "../dashboard.module.js";

/** Its component runs an Effect query that calls a server action on this module's service. */
@Page(Dashboard, "/dashboard")
@UseModule(DashboardModule)
export class DashboardPage {}
