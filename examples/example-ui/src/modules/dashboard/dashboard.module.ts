import { Module, UseLayer } from "@efkit/core";
import { DashboardService } from "./services/dashboard.service.js";

@Module()
@UseLayer(DashboardService)
export class DashboardModule {}
