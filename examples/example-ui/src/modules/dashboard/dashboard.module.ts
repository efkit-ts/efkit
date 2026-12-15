import { Module, UseLayer } from "@efkit/core";
import { DashboardService } from "./application/services/dashboard.service.js";

@Module()
@UseLayer(DashboardService)
export class DashboardModule {}
