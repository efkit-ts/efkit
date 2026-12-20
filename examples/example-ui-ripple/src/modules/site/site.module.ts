import { Module, UseLayer } from "@efkit/core";
import { UseUi } from "@efkit/ui-platform";
import { VisitsAction } from "./actions/visits.handler.actions.js";
import { VisitorsService } from "./services/visitors.service.js";

@Module()
@UseLayer(VisitorsService)
@UseUi("/", { routes: "./{pages,layouts,slots}/*.ts", actions: [VisitsAction] })
export class SiteModule {}
