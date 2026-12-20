import type { ActionContext } from "@efkit/ui-platform";
import { serviceKey } from "@efkit/core";
import { Action } from "@efkit/ui-platform";
import { VisitorsService } from "../services/visitors.service.js";
import { Visits } from "./visits.actions.js";

/** Returns the service's stream: the browser reads each count as the server produces it. */
@Action(Visits)
export class VisitsAction {
  *handle(_context: ActionContext<typeof Visits>) {
    const service = yield* serviceKey(VisitorsService);
    return service.visits;
  }
}
