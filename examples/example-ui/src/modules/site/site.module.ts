import { Module, UseLayer } from "@efkit/core";
import { UseUi } from "@efkit/ui-platform";
import { VisitorsService } from "./services/visitors.service.js";

@Module()
@UseLayer(VisitorsService)
@UseUi("/", { routes: "./{pages,layouts,slots}/*.ts" })
export class SiteModule {}
