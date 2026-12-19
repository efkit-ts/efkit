import { Module, UseLayer } from "@efkit/core";
import { UseUi } from "@efkit/ui-platform";
import { DashboardService } from "./services/dashboard.service.js";

// A page declared with a Route carries the route's own path, so it is mounted at `/`.
@Module()
@UseLayer(DashboardService)
@UseUi("/", { routes: "./pages/*.ts" })
export class DashboardModule {}
