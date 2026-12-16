import { Module, UseLayer } from "@efkit/core";
import { VisitorsService } from "./services/visitors.service.js";

// Global, so a page's server function reads the visitors this module owns.
@Module({ visibility: "global" })
@UseLayer(VisitorsService)
export class SiteModule {}
