import { Module, UseLayer } from "@efkit/core";
import { VisitorsService } from "./services/visitors.service.js";

@Module()
@UseLayer(VisitorsService)
export class SiteModule {}
