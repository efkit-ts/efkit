import type { Route, Router } from "@efkit/ui-platform/router";
import type { Cells } from "../services/cells.js";

/** What a component's router reads: the router of the page, and the cells it keeps its state in. */
export interface RouterHost {
  readonly router: Router<Route>;
  readonly cells: Cells;
}
