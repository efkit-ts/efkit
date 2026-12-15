import { Module, UseLayer } from "@efkit/core";
import { VisitorsService } from "./application/services/visitors.service.js";

@Module()
@UseLayer(VisitorsService)
export class SiteModule {}
