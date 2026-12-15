import { UseModule } from "@efkit/core";
import { Page } from "@efkit/ui-platform";
import { Dashboard } from "../components/dashboard.tsrx";
import { DashboardModule } from "../dashboard.module.js";

/** Its component runs an Effect query against this module's service, as a browser query would. */
@Page(Dashboard, "/dashboard")
@UseModule(DashboardModule)
export class DashboardPage {}
